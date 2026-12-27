import * as oidc from "../../../server/node_modules/openid-client/build/index.js";
import { repositoryServer } from "../../../server/dist/tests/service.js";

let app, provider;
async function close() {
  await app?.close();
  process.exit();
}
process.on("disconnect", close);
process.on("SIGTERM", close);
process.on("message", async ({ operation, issuer, options, origin }) => {
  if (operation === "start") {
    provider = {
      tenant: options.tenant,
      origin: "",
      directory: { endpoint: issuer + "/v1.0/me/transitiveMemberOf" },
      connect: () =>
        oidc.discovery(new URL(issuer), "test", {}, oidc.ClientSecretPost("secret"), {
          execute: [oidc.allowInsecureRequests],
        }),
    };
    app = await repositoryServer({ ...options, provider });
    process.send({ address: await app.listen({ host: "127.0.0.1", port: 0 }) });
  } else if (operation === "origin") {
    provider.origin = origin;
    process.send({ ready: true });
  } else await close();
});
