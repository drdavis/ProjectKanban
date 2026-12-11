# Managed signer interoperability probe

This operator-run probe verifies that an existing Google Cloud KMS `EC_SIGN_ED25519` key version can sign the same compact Community lease that the application verifies offline. It never provisions a key, changes IAM, uses application routes, or emits credentials, public keys, signatures, or lease text.

## Local protocol mock

The automated test is entirely local. It injects a fetch fixture and a generated Node Ed25519 key pair while asserting the fixed `cloudkms.googleapis.com` URLs and the raw base64 `data` request format:

```sh
node --test tests/managed-signer.test.mjs
```

No Google credentials or network access are used by this test.

## Real managed test

Use only an existing development/test/staging/sandbox key version. Pass its complete resource name explicitly; the probe does not discover or guess projects, locations, keys, or versions. The `--test-key` acknowledgement is mandatory:

```sh
node scripts/verify-managed-signer.mjs --test-key projects/projectkanban-dev/locations/LOCATION/keyRings/TEST_RING/cryptoKeys/TEST_KEY/cryptoKeyVersions/1
```

Authenticate the operator with `gcloud` beforehand. That identity must have narrowly scoped `cloudkms.cryptoKeyVersions.viewPublicKey` and `cloudkms.cryptoKeyVersions.useToSign` permissions (the permissions needed for GetPublicKey and AsymmetricSign) on that existing development key only. Do not provide production access.

The probe obtains an access token with quiet `gcloud auth print-access-token`, calls only Google Cloud KMS REST v1 with redirects disabled and a timeout, and signs fixed synthetic report-only `.invalid` Community claims. Output is an aggregate JSON result containing booleans and a sanitized failure category only. Use the key version resource name returned by Cloud KMS. Run the probe only after confirming it is assigned for development testing. Success requires offline `Current`, `Grace`, and exclusive-expiry checks through `lib/entitlement-lease.ts`.

[Cloud KMS Ed25519 algorithm reference](https://docs.cloud.google.com/kms/docs/algorithms#elliptic_curve_signing_algorithms)
