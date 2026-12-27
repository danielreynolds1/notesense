# Entra configuration

Use two registrations in the same directory as `NOTESENSE_TENANT`. Configure only that tenant's v2 issuer. Use the public HTTPS origin as `NOTESENSE_ORIGIN` without a path or trailing slash. Keep the editor at its original origin to retain local browser storage.

## Editor web application

Register `<origin>/api/v2/callback` as a **Web** redirect URI. Supply the client ID and confidential-client credential through `NOTESENSE_CLIENT_ID` and `NOTESENSE_CLIENT_SECRET`. The [authorisation code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) uses PKCE S256, state, nonce, `openid profile offline_access` and delegated Graph `User.Read`. Do not grant the editor application roles for publishing.

The API verifies the signature and key ID against discovery metadata and requires the configured issuer, editor audience, lifetime, nonce, tenant `tid`, object `oid` and subject. The name is a display label only. The Secure, HttpOnly, SameSite=Lax host cookie carries a random handle. Every protected reader request needs the current `X-Context`. Mutations and searches also require the exact Origin and `X-CSRF`. No reader endpoint accepts a bearer token.

Each operation resolves [/me/transitiveMemberOf](https://learn.microsoft.com/en-us/graph/api/user-list-transitivememberof?view=graph-rest-1.0), requesting IDs in pages up to 999. It exhausts trusted continuations, ignores non-group directory objects and deduplicates group IDs. Test nested membership and group overage in the real tenant. Allow outbound HTTPS only to the configured Entra and Graph hosts, the journal, and the deployment's other required services. The default graph budget is five seconds. A timeout, malformed page or throttled lookup fails closed. The backoff is shared across pods. Never cache memberships to avoid directory latency.

## Management API

Use a distinct resource registration with the access token version set to 2. Set `NOTESENSE_AUDIENCE` to its client ID. Add the [optional access-token claim](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference) `idtyp`. Expose **application** roles `Reports.Publish` and `Grants.Manage`. Assign the first to the engineering generator and the second to a separate access administrator. Grant admin consent for each workload's assignment. Prefer separate managed or federated workload identities or certificates. Obtain tokens using [client credentials](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow) and the resource's `/.default` scope. Send the access token as `Authorization: Bearer <token>` without browser credentials.

Require a valid tenant signature, exact API audience, issuer, lifetime, `ver=2.0`, `idtyp=app`, client `azp`, service principal `oid` and the endpoint's role in `roles`. Reject delegated `scp`, cookies, editor context and CSRF headers. The validated client and principal form the actor. Context and management audit allow either role. Publishing cannot enumerate grants. Managing grants cannot inspect a report or publish. No application role authorises reader access, Graph delegation or note editing.

## Secrets, rotation and diagnostics

Mount `NOTESENSE_PROTECTION_PEM` as the **path** to a restricted PEM certificate and matching RSA private key shared across API pods. Keep it outside PostgreSQL, the database backup, container images and the journal. Login attempts, token sets and the editor session are protected with ASP.NET Core Data Protection. The [shared key ring](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/overview?view=aspnetcore-10.0) is wrapped with that certificate and stored in `login.keys`. The database role for readers outside the service must have no access to this schema.

For certificate rotation, first roll out the new decryption certificate via `NOTESENSE_PREVIOUS_PROTECTION_PEM` to every replica. Then swap the paths so new keys use the new certificate while old keys can still be read. Keep previous certificates available until every retained key requiring them is retired. For the web credential, deploy the new secret, test callback and renewal on all replicas, then remove the old credential. On isolated restore, discard the login schema's data and rotate protection and epoch before any new sign-in.

Disable URI, request body, header and response logging at ingress, sidecars and telemetry exporters. Exclude raw SQL, parameters, provider errors and token payloads. The application emits only aggregate timing and categorical failure information. Never send credentials to a logging service. Request traces must not include paths containing identifiers or callback query parameters.

Run the controlled checks from the repository root after building the service.

```sh
node integration/with-journal.mjs integration/with-postgres.mjs --test integration/identity.test.mjs
```

The test-only issuer is loopback-only and uses synthetic keys. It tests validation failures, replay, two distinct app processes, renewal during cancellation, queued logout, membership paging and both application roles. Real-tenant approval needs separate evidence.

## Production acceptance

**Approval withheld.** A synthetic issuer or a controlled browser pass cannot authorise deployment. Record all of the following on a restricted representative installation before the release owner can change the decision. Keep only aggregate values, opaque test labels and evidence references in a release report.

1. Register the real redirect URI, workload audience and application roles. Check separate publication and grant clients, explicit consent, rejected roleless, wrong-audience and delegated tokens, and the absence of credentials, callback parameters and search text in logs.
2. With four test users, verify both direct and nested group access, overlapping grants, a reader in neither group and a withdrawn final grant on both pods. Include an account with group-claim overage and a membership that appears only on a subsequent Graph page. Record the page count, directory durations and proof that the last page was consumed. Test missing pages, throttling and timeouts in an isolated fault-injection environment. Protected requests must fail closed.
3. Cross a real access-token expiry on two pods using the same session. Verify one successful renewal, re-resolution of membership, cancellation, sign-out during queued work, and refusal after revocation or failed renewal. Do not retain delegated credentials in evidence.
4. Measure a warm, disk-backed, restricted corpus with 50,000 distinct permitted pages, about 500 eligible words per page and additional denied and private hits. Confirm a measured 50 ms client round trip. Use the built editor and the [presentation trace](../web/tests/benchmark/searchTrace.mjs). Use the actual Graph path for every operation and preserve real pagination, user distribution and timings. Run at least 100 uncached trials per case for `Dolphin` with four expected pages, `Dolphin` after correction with three, and `olph` after correction with three. Review identities, fields, versions, order and excerpts against independently approved expectations. Reject any wrong, missing, extra, stale or timed-out result and any unrounded nearest-rank p95 of 200 ms or more. Report cold start, renewal and throttling separately.
5. Verify the site's TLS gateway, encrypted storage, journal conditional-write and retention policies, failover quorum, backup age and isolated restore. Record the exact image digests and the release owner's decision. Incomplete evidence keeps the installation closed to production.
