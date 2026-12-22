/**
 * Where Perfume Aura may send mail from. Both apps share this list, so moving
 * between approved providers is a settings change, not a code change. A new
 * provider still needs a reviewed edit here and its SPF and DKIM in DNS.
 */
const APPROVED_SMTP_HOSTS: ReadonlySet<string> = new Set([
  "smtp.hostinger.com",
  "smtp.resend.com",
  "smtp-relay.brevo.com",
]);

const SENDER_DOMAIN = "perfumeaura.com";

export type SmtpEnvironment = Readonly<{
  host: string | undefined;
  port: string | undefined;
  secure: string | undefined;
  user: string | undefined;
  password: string | undefined;
  from: string | undefined;
}>;

export type SmtpProblem = "incomplete" | "host" | "port" | "secure" | "from";

export type ResolvedSmtp = Readonly<{
  from: string;
  options: Readonly<{
    host: string;
    port: number;
    secure: boolean;
    requireTLS: boolean;
    auth: Readonly<{ user: string; pass: string }>;
    tls: Readonly<{ minVersion: "TLSv1.2"; rejectUnauthorized: true; servername: string }>;
    disableFileAccess: true;
    disableUrlAccess: true;
    logger: false;
    debug: false;
    connectionTimeout: number;
    greetingTimeout: number;
    socketTimeout: number;
  }>;
}>;

/** One mailbox on our own domain, bare or as `Name <mailbox>`. */
function isOwnSender(from: string): boolean {
  if (/[\r\n]/.test(from)) return false;
  const address = /^[^<>@]*<([^<>\s]+)>$/.exec(from)?.[1] ?? from;
  return /^[^\s@<>,;]+@[^\s@<>,;]+$/.test(address) &&
    address.toLowerCase().endsWith(`@${SENDER_DOMAIN}`);
}

/** Port 465 is TLS from the first byte; port 587 must upgrade or fail. */
export function resolveSmtp(
  environment: SmtpEnvironment,
): Readonly<{ ok: true; value: ResolvedSmtp }> | Readonly<{ ok: false; problem: SmtpProblem }> {
  const host = environment.host?.trim().toLowerCase();
  const user = environment.user?.trim();
  const from = environment.from?.trim();
  const port = environment.port?.trim();
  const secure = environment.secure?.trim().toLowerCase();
  if (!host || !user || !environment.password || !from || !port || !secure) {
    return { ok: false, problem: "incomplete" };
  }
  if (!APPROVED_SMTP_HOSTS.has(host)) return { ok: false, problem: "host" };
  if (port !== "465" && port !== "587") return { ok: false, problem: "port" };
  if (secure !== (port === "465" ? "true" : "false")) return { ok: false, problem: "secure" };
  if (!isOwnSender(from)) return { ok: false, problem: "from" };
  return {
    ok: true,
    value: {
      from,
      options: {
        host,
        port: Number(port),
        secure: port === "465",
        requireTLS: port === "587",
        auth: { user, pass: environment.password },
        tls: { minVersion: "TLSv1.2", rejectUnauthorized: true, servername: host },
        disableFileAccess: true,
        disableUrlAccess: true,
        logger: false,
        debug: false,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      },
    },
  };
}
