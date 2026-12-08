# Passport NFC capture contract

Metadusk Trust Services (MTS) accepts an optional first-party ICAO 9303 passport-chip bundle on an individual KYC request. The mobile application is responsible for NFC transport (including BAC/PACE access control and chip-file reading); Metadusk Trust Services (MTS) owns validation, passive-authenticity verification, policy and normalized outcomes.

## Request shape

Add `passportChip` to the existing `POST /v1/products/kyc/verifications` JSON request:

```json
{
  "passportChip": {
    "standard": "icao9303",
    "readAt": "2026-12-01T11:59:00.000Z",
    "sodBase64": "<base64 of raw EF.SOD bytes>",
    "dataGroups": [
      {
        "number": 1,
        "dataBase64": "<base64 of raw EF.DG1 bytes>"
      },
      {
        "number": 2,
        "dataBase64": "<base64 of raw EF.DG2 bytes>"
      }
    ]
  }
}
```

- `sodBase64` contains the raw EF.SOD CMS object, not a parsed or re-serialized representation.
- Each data-group entry contains the raw EF.DG file bytes read from the chip.
- DG1 is mandatory because it binds the chip's machine-readable zone to the presented document.
- DG2 is recommended for face comparison when the applicable workflow and consent allow it.
- Additional DG files can be sent by their ICAO number (DG1–DG16).
- `readAt` is the UTC completion time of the NFC read. The API currently accepts reads no older than 30 minutes and no more than five minutes in the future.
- The API rejects duplicate/unknown fields, duplicate DG numbers, missing DG1, invalid Base64, more than 16 DG entries, SOD above 2 MiB, any single DG above 2 MiB, and a total decoded chip bundle above 8 MiB.
- The overall JSON request limit is 26 MiB to accommodate bounded Base64 chip data plus the existing document evidence envelope.

## Mobile capture responsibilities

1. Obtain explicit user consent before NFC access and show the purpose of the read.
2. Read the passport MRZ and use the required access-control protocol locally (BAC or PACE as supported by the document and reader library).
3. Read EF.SOD and the selected EF.DG files without changing their bytes.
4. Send the raw file bytes in the envelope above over authenticated TLS to Metadusk Trust Services (MTS).
5. Do not persist chip files, MRZ access keys, CAN/PIN material, parsed identity fields or chip-read diagnostics in app storage, analytics or crash reports.
6. Clear temporary buffers and abandon the operation when the user cancels or the request is aborted.

The mobile app must never send BAC/PACE secrets, MRZ-derived access keys, CAN, PIN, or cryptographic session keys to Metadusk Trust Services (MTS). Those are used only by the local NFC reader to access the chip.

## Current implementation boundary

The service currently validates the envelope shape, timestamp, Base64 encoding, required DG1, duplicate group IDs and strict size bounds. It does **not** yet parse EF.SOD/CMS, validate the document signer certificate chain against a controlled CSCA trust store, verify EF.DG hashes, or compare DG1 to OCR/MRZ. The existing passport authenticity stage remains fail-closed until a separately qualified first-party cryptographic verifier is connected.

The mobile NFC reader implementation is not part of this repository's current service package. This document defines the API handoff contract; it does not claim that an Android/iOS NFC capture screen or production NFC reader has been delivered.
