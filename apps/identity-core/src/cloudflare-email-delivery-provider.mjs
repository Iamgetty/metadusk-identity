const clean = (value, fallback) => String(value ?? fallback).replace(/[\r\n\u0000-\u001f\u007f]/g, " ").slice(0, 180);
const validEmail = value => typeof value === "string" && value.length <= 254 &&
  /^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);

/** DII email provider that sends through the isolated Cloudflare SES relay. */
export function createEmailDeliveryProvider({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const endpoint = env.IDENTITY_EMAIL_RELAY_URL;
  const token = env.IDENTITY_EMAIL_RELAY_TOKEN;
  if (typeof endpoint !== "string" || !/^https:\/\/[a-z0-9.-]+\/send$/.test(endpoint) ||
      typeof token !== "string" || token.length < 32 || typeof fetchImpl !== "function") {
    throw new TypeError("A valid Cloudflare email relay URL and authentication token are required.");
  }

  const send = async (payload, purpose) => {
    if (!payload || !validEmail(payload.email) || typeof payload.token !== "string" ||
        !/^[A-Za-z0-9_-]{40,256}$/.test(payload.token)) {
      throw new TypeError("A valid recipient and opaque account-security token are required.");
    }
    const reset = purpose === "password_reset";
    const text = [
      "Hello " + clean(payload.displayName, "there") + ",", "",
      reset ? "A password reset was requested for your Metadusk Identity account." :
        "Verify the email address associated with your Metadusk Identity account.",
      "", "Your one-time security token is: " + payload.token,
      "Expires: " + clean(payload.expiresAt, "the stated expiry"), "",
      "If you did not request this, you can ignore this message.", "Metadusk Identity"
    ].join("\n");
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        to: payload.email,
        subject: reset ? "Reset your Metadusk Identity password" : "Verify your Metadusk Identity email",
        text,
        purpose
      }),
      signal: AbortSignal.timeout(8000),
      redirect: "error"
    });
    if (!response.ok) throw new Error("Cloudflare email relay failed with HTTP " + response.status + ".");
    return response.json();
  };

  return Object.freeze({
    sendPasswordReset: payload => send(payload, "password_reset"),
    sendEmailVerification: payload => send(payload, "email_verification"),
    async healthCheck() {
      try {
        const response = await fetchImpl(endpoint.replace(/\/send$/, "/health"), {
          headers: { authorization: "Bearer " + token },
          signal: AbortSignal.timeout(3000),
          redirect: "error"
        });
        if (!response.ok) return false;
        return (await response.json()).configured === true;
      } catch { return false; }
    }
  });
}
