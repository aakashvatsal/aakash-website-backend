import { createHash } from "node:crypto";
export type Provider = "jsearch" | "himalayas" | "jooble";
export const searches = [
  "fractional CTO",
  "AI automation consultant",
  "SaaS technical architect",
  "startup technology advisor",
  "backend engineering consultant",
  "AI software engineering evaluator",
];
export const str = (v: unknown, n = 1000) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
export const httpsUrl = (v: unknown) => {
  try {
    const u = new URL(str(v, 4000));
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
};
export function normalize(source: Provider, r: any, query: string) {
  const title = str(r.job_title ?? r.title, 300),
    company = str(r.employer_name ?? r.companyName ?? r.company, 300);
  const url = httpsUrl(r.job_apply_link ?? r.applicationLink ?? r.link);
  if (!title || !company || !url) return null;
  const description = str(
    r.job_description ?? r.description ?? r.excerpt ?? r.snippet,
    18000,
  );
  const type = str(r.job_employment_type ?? r.employmentType ?? r.type, 200);
  const location = str(
    r.job_location ?? r.location ?? (r.job_is_remote ? "Remote" : ""),
    300,
  );
  const restrictions = Array.isArray(r.locationRestrictions)
    ? r.locationRestrictions.map((x) => str(x, 100)).filter(Boolean)
    : [];
  const text = `${title} ${type} ${description}`;
  const flexible =
    /\b(fractional|part[ -]?time|consultant|consulting|contractor|contract|advisor|advisory|freelance)\b/i.test(
      `${title} ${type}`,
    ) || /\bpart[ -]?time\b/i.test(description);
  const fullTime =
    /\bfull[ -]?time\b/i.test(`${title} ${type}`) ||
    /\b(?:40|35|30)\s*(?:hours|hrs)\s*(?:per|a|\/)\s*week\b/i.test(text);
  const conflict =
    /\b(equity.only|unpaid|volunteer|commission.only)\b/i.test(text) ||
    /\b(?:sports academy management|freight forwarding software)\b/i.test(
      `${title} ${description}`,
    );
  const restricted =
    restrictions.length > 0 &&
    !restrictions.some((x) => /^(india|in|worldwide)$/i.test(x));
  const geography =
    source === "himalayas" && !restricted
      ? "India search; verify requirements"
      : "Eligibility unverified";
  const eligible = flexible && !fullTime && !conflict && !restricted;
  const roleMatch =
    /\b(cto|chief technology|architect|ai automation|technical advisor|technology advisor|backend|engineering consultant|software engineering)\b/i.test(
      title,
    );
  const fingerprint = createHash("sha256")
    .update(
      `${company.toLowerCase().replace(/[^a-z0-9]/g, "")}:${title.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
    )
    .digest("hex");
  const score = eligible ? (roleMatch ? 65 : 45) : 0;
  // Never infer hours, salary, work authorization, or permission from a search query.
  const id = createHash("sha256").update(`${source}:${url}`).digest("hex");
  const expiry =
    typeof r.expiryDate === "number" ? new Date(r.expiryDate * 1000) : null;
  const expired =
    expiry !== null && Number.isFinite(+expiry) && +expiry < Date.now();
  return {
    _id: id,
    fingerprint,
    source,
    title,
    company,
    url,
    description,
    type,
    location,
    restrictions,
    geography,
    query,
    eligible: eligible && !expired,
    score: expired ? 0 : score,
    reason: expired
      ? "Expired listing"
      : !flexible
        ? "Part-time arrangement not established"
        : fullTime
          ? "Full-time or high-hours role"
          : conflict
            ? "Potential conflict or unpaid work"
            : restricted
              ? "Location restriction"
              : "Review hours, pay, eligibility and conflicts",
    salary:
      str(r.salary, 200) ||
      [
        r.job_min_salary ?? r.minSalary,
        r.job_max_salary ?? r.maxSalary,
        r.job_salary_currency ?? r.currency,
        r.job_salary_period ?? r.salaryPeriod,
      ]
        .filter((x) => x != null && x !== "")
        .join(" "),
    expiryAt: expiry && Number.isFinite(+expiry) ? expiry : null,
    sourceGuid: httpsUrl(r.guid),
    seenAt: new Date(),
  };
}
export function verifiedFacts(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.map((x) => str(x, 600)).filter(Boolean))].slice(
    0,
    80,
  );
}
export function selectFacts(facts: string[], indices: unknown) {
  return Array.isArray(indices)
    ? [
        ...new Set(
          indices.filter(
            (i) => Number.isInteger(i) && i >= 0 && i < facts.length,
          ),
        ),
      ]
        .slice(0, 18)
        .map((i) => facts[i])
    : [];
}
