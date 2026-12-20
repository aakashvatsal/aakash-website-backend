import { normalize, selectFacts, verifiedFacts, httpsUrl } from "./career-core";
import { renderCareerPdf } from "./career-pdf";
const sample = {
  job_title: "Fractional CTO",
  employer_name: "Example Inc",
  job_apply_link: "https://careers.example.com/jobs/1",
  job_employment_type: "Part-time",
};
describe("Career Studio", () => {
  it("accepts fractional roles and preserves direct job link", () => {
    const x = normalize("jsearch", sample, "CTO");
    expect(x?.eligible).toBe(true);
    expect(x?.url).toBe(sample.job_apply_link);
  });
  it("excludes full-time and high-hour roles", () => {
    expect(
      normalize(
        "jsearch",
        { ...sample, job_employment_type: "Full-time" },
        "CTO",
      )?.eligible,
    ).toBe(false);
    expect(
      normalize(
        "jsearch",
        { ...sample, job_description: "40 hours per week" },
        "CTO",
      )?.eligible,
    ).toBe(false);
  });
  it("excludes unpaid and known conflict phrases", () => {
    expect(
      normalize("jsearch", { ...sample, job_description: "equity only" }, "CTO")
        ?.eligible,
    ).toBe(false);
  });
  it("excludes explicit geographic restriction", () => {
    expect(
      normalize(
        "himalayas",
        {
          title: "Fractional CTO",
          companyName: "Example Inc",
          applicationLink: "https://himalayas.app/example",
          locationRestrictions: ["United States"],
        },
        "CTO",
      )?.eligible,
    ).toBe(false);
  });
  it("never assumes compensation or geographic eligibility from query", () => {
    const x = normalize("jsearch", sample, "CTO");
    expect(x?.salary).toBe("");
    expect(x?.geography).toBe("Eligibility unverified");
  });
  it("has stable source id and cross-source employer-role fingerprint", () => {
    const a = normalize("jsearch", sample, "CTO"),
      b = normalize(
        "himalayas",
        {
          title: "Fractional CTO",
          companyName: "Example Inc",
          applicationLink: "https://himalayas.app/example",
        },
        "CTO",
      );
    expect(a?._id).toBe(normalize("jsearch", sample, "Different query")?._id);
    expect(a?.fingerprint).toBe(b?.fingerprint);
  });
  it("rejects unsafe URLs", () => {
    expect(httpsUrl("javascript:alert(1)")).toBe("");
    expect(httpsUrl("https://user:pass@example.org")).toBe("");
  });
  it("only selects exact verified facts", () => {
    expect(selectFacts(["Role A", "Skill B"], [1, 1, 0, 999, "0", -1])).toEqual(
      ["Skill B", "Role A"],
    );
    expect(verifiedFacts(["A", "A", " ", false])).toEqual(["A"]);
  });
  it("creates extractable PDF with multiple pages and escaped text", () => {
    const pdf = renderCareerPdf(
      Array.from({ length: 70 }, (_, i) => `Line ${i} (test) \\ example`).join(
        "\n",
      ),
    ).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/Count 2");
    expect(pdf).toContain("\\(test\\)");
    expect(pdf).toContain("%%EOF");
  });
  it("fails safely on unsupported script", () => {
    expect(() => renderCareerPdf("नमस्ते")).toThrow();
  });
});
