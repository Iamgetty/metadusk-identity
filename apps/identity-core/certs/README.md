# Customer database trust certificates

Place the approved AWS RDS CA bundle at `customer-rds-ca.pem` in this directory before building a customer-connected runtime.

- Lambda ZIP packaging copies this directory to `/var/task/certs`.
- The container image copies this directory to `/app/certs`.
- Configure `TRADEMATE_IDENTITY_PGSSLROOTCERT` to the corresponding absolute path.
- Use the official AWS RDS global or region-specific PEM bundle for the customer's actual database region.
- This is public trust material, not a secret. Do not put database credentials or private keys in this directory.

The build remains possible without the PEM file for CI-only packaging; the customer database adapters fail closed at startup if the configured CA file is missing or invalid.
