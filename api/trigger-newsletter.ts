// Sunday-morning trigger for the weekly Junk Mail issue.
//
// Vercel Cron calls this route (see "crons" in vercel.json). It starts the
// "Newsletter Weekly Ensure" GitHub Actions workflow, which scrapes Telegram,
// generates the issue and publishes it. GitHub's own schedule has been firing
// hours late for this account, so the on-time start comes from here and the
// workflow's daily schedule stays as the safety net.
//
// Required Vercel environment variables (Production):
//   CRON_SECRET            any long random string. Vercel sends it as
//                          "Authorization: Bearer <CRON_SECRET>" on cron calls.
//   GITHUB_DISPATCH_TOKEN  fine-grained GitHub token for this repo only, with
//                          Actions: Read and write.
// Optional:
//   GITHUB_REPO            defaults to jbreezyasf/fromimpacttoincome
//   NEWSLETTER_WORKFLOW    defaults to newsletter-ensure.yml

const DEFAULT_REPO = "jbreezyasf/fromimpacttoincome";
const DEFAULT_WORKFLOW = "newsletter-ensure.yml";

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  // Fail closed: with no secret configured, nobody can trigger a run.
  if (!secret) {
    return json(500, { ok: false, error: "CRON_SECRET is not set" });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return json(401, { ok: false, error: "unauthorized" });
  }

  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) {
    return json(500, { ok: false, error: "GITHUB_DISPATCH_TOKEN is not set" });
  }

  const repo = process.env.GITHUB_REPO || DEFAULT_REPO;
  const workflow = process.env.NEWSLETTER_WORKFLOW || DEFAULT_WORKFLOW;

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "fromimpacttoincome-newsletter-trigger",
      },
      body: JSON.stringify({ ref: "main" }),
    },
  );

  // GitHub answers 204 with no body when the run was queued.
  if (res.status === 204) {
    return json(200, { ok: true, dispatched: workflow });
  }

  // A non-2xx here makes the cron show as failed in Vercel, which is the point:
  // an expired token should be visible, not silent.
  const detail = (await res.text()).slice(0, 300);
  return json(502, { ok: false, github_status: res.status, detail });
}
