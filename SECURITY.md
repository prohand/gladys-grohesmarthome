# Security policy

## Supported versions

Only the latest release of the GROHE Smarthome integration receives security fixes.
Update the integration from the Gladys store before reporting an issue.

| Version      | Supported |
| ------------ | --------- |
| 1.x (latest) | Yes       |
| older        | No        |

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub: open the **Security** tab of
[prohand/gladys-grohesmarthome](https://github.com/prohand/gladys-grohesmarthome/security),
then **Report a vulnerability**.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- any log line that helps (remove e-mail addresses, passwords and tokens first).

You should get a first answer within 7 days. A fix is released as a new version of
the integration, and the advisory is published once users can update.

## How the integration handles your GROHE account

- The e-mail and password are stored by Gladys in the integration configuration (the
  password in a `secret` field). They are only sent to the GROHE cloud
  (`idp2-apigw.cloud.grohe.com`), over HTTPS.
- The GROHE access and refresh tokens stay in memory. Nothing is written to disk: a
  restart signs in again.
- The password and the tokens are never written in the logs, detailed logs included.
- The integration only talks to the GROHE cloud and to Gladys. It opens no port.
- The container runs as a non-root user, on a read-only file system (only `/data` is
  writable, and the integration does not use it).

## Scope

In scope: the code of this repository and the Docker image it publishes.

Out of scope: Gladys Assistant itself (report to
[GladysAssistant/Gladys](https://github.com/GladysAssistant/Gladys/security)), the GROHE
cloud and the GROHE apps (report to GROHE).

## Good practices for users

- Use a strong password, unique to your GROHE account.
- Keep secrets only in the integration's secret fields.
- Keep Gladys and the integration up to date.
