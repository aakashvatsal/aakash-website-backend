import { CareerService } from "./career.service";
describe("Career provider adapters (mocked HTTP)", () => {
  let svc: CareerService;
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    const env = {
      CAREER_STUDIO_ENABLED: "true",
      CAREER_JSEARCH_API_KEY: "mock-j",
      CAREER_HIMALAYAS_API_KEY: "mock-h",
      CAREER_JOOBLE_API_KEY: "mock-o",
      CAREER_TSENTA_API_KEY: "sk_live_mock",
    };
    svc = new CareerService(
      {} as any,
      { get: (k: string) => env[k] } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    fetchMock = jest
      .spyOn(global, "fetch")
      .mockResolvedValue({
        ok: true,
        json: async () => ({ data: [], jobs: [] }),
      } as Response);
  });
  afterEach(() => fetchMock.mockRestore());
  it("calls JSearch documented route with server-side key", async () => {
    await svc.search("jsearch", "fractional CTO");
    expect(fetchMock.mock.calls[0][0]).toContain("/jsearch/search-v2?");
    expect(fetchMock.mock.calls[0][1].headers["x-api-key"]).toBe("mock-j");
  });
  it("uses Himalayas country filter and Bearer token", async () => {
    await svc.search("himalayas", "CTO");
    expect(fetchMock.mock.calls[0][0]).toContain("country=IN");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer mock-h",
    );
  });
  it("uses India Jooble endpoint and POST search", async () => {
    await svc.search("jooble", "CTO");
    expect(fetchMock.mock.calls[0][0]).toContain("in.jooble.org/api/");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
  });
  it("checks Tsenta live key without an application write", async () => {
    await expect(svc.tsentaConnection()).resolves.toEqual({
      connected: true,
      readOnly: true,
    });
    expect(fetchMock.mock.calls[0][0]).toContain("/partner/usage");
    expect(fetchMock.mock.calls[0][1].method).toBeUndefined();
  });
  it("blocks live applications by default even with live credentials", async () => {
    await expect(
      svc.startApplication("id", { consent: true, eligibilityConfirmed: true }),
    ).rejects.toThrow("Live Tsenta disabled");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not disclose provider body or secrets on errors", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ secret: "mock-o" }),
    } as Response);
    await expect(svc.search("jooble", "CTO")).rejects.toThrow(
      "Provider HTTP 401",
    );
  });
});

describe("Career connection diagnostics and recovery", () => {
  let svc: CareerService;
  let fetchMock: jest.SpyInstance;
  let latest: any;
  let checks: any;
  let leases: any;
  let env: Record<string, string>;
  beforeEach(() => {
    latest = null;
    checks = {
      findOne: jest.fn(async () => latest),
      updateOne: jest.fn(async (_filter, update) => { latest = { ...latest, ...update.$set }; }),
    };
    leases = { acquire: jest.fn(async () => ({ key: "check" })), release: jest.fn(async () => undefined) };
    env = { CAREER_STUDIO_ENABLED: "true", CAREER_JSEARCH_API_KEY: "j", CAREER_HIMALAYAS_API_KEY: "h", CAREER_JOOBLE_API_KEY: "o", CAREER_TSENTA_API_KEY: "sk_live_mock" };
    svc = new CareerService({ db: { collection: jest.fn((name) => {
      if (name !== "career_integration_checks") throw new Error(`Unexpected collection: ${name}`);
      return checks;
    }) } } as any, { get: (k: string) => env[k] } as any, {} as any, leases, {} as any);
    fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, json: async () => ({ data: [], jobs: [] }) } as Response);
  });
  afterEach(() => fetchMock.mockRestore());
  it("checks all four providers without discovery writes or application submissions", async () => {
    const result = await svc.checkIntegrations();
    expect(result.providers).toHaveLength(4);
    expect(result.providers.every(p => p.ok)).toBe(true);
    expect(result.providers.find(p => p.provider === "himalayas")).toMatchObject({ returned: 0, ok: true });
    expect(latest.state).toBe("completed");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("applications"))).toBe(false);
    expect(leases.release).toHaveBeenCalled();
  });
  it("keeps provider failures independent and avoids a request for a missing key", async () => {
    delete env.CAREER_JSEARCH_API_KEY;
    const result = await svc.checkIntegrations();
    expect(result.providers.find(p => p.provider === "jsearch")).toMatchObject({ ok: false, configured: false, error: "API key missing" });
    expect(result.providers.filter(p => p.ok)).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("rate limits connection checks independently of discovery", async () => {
    await svc.checkIntegrations();
    await expect(svc.checkIntegrations()).rejects.toThrow("once per minute");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it("only permits recovery for a previous missing key now configured", () => {
    const historical = { providers: [{ provider: "jsearch", ok: false, error: "API key missing" }] };
    expect(svc["canRecoverMissingKey"](historical)).toBe(true);
    delete env.CAREER_JSEARCH_API_KEY;
    expect(svc["canRecoverMissingKey"](historical)).toBe(false);
    expect(svc["canRecoverMissingKey"]({ providers: [{ provider: "jooble", ok: false, error: "Provider HTTP 401" }] })).toBe(false);
  });
});

describe("Career profile suggestions and automatic preparation", () => {
  let svc: CareerService;
  let env: Record<string, string>;
  let profile: any;
  let run: any;
  let selected: any[];
  let updates: any[];
  let draft: jest.SpyInstance;
  const cursor = (rows: any[]) => ({ sort: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), toArray: async () => rows });
  beforeEach(() => {
    env = { CAREER_STUDIO_ENABLED: "true", PERSONAL_OS_AUTOMATION_ENABLED: "true" };
    profile = null; run = null; selected = []; updates = [];
    const collections: Record<string, any> = {
      career_profile: { findOne: async () => profile, updateOne: jest.fn(async (_f, u) => { profile = u.$set; }) },
      career_runs: { findOne: async () => run, find: () => cursor([]), updateOne: jest.fn(async (_f, u) => {
        updates.push(u);
        if (!run) run = { ...u.$setOnInsert };
        Object.assign(run, u.$set);
        if (u.$addToSet) run.attemptedJobIds = [...(run.attemptedJobIds || []), u.$addToSet.attemptedJobIds];
        if (u.$push) run.providers = [...(run.providers || []), u.$push.providers];
      }) },
      career_opportunities: { find: jest.fn((filter) => cursor(selected.filter(j => !(filter._id?.$nin || []).includes(j._id)))) },
      career_applications: { find: () => cursor([]) },
      career_integration_checks: { findOne: async () => null },
    };
    svc = new CareerService({ db: { collection: (name: string) => collections[name] } } as any,
      { get: (key: string) => env[key] } as any, {} as any,
      { acquire: async () => ({key: "lease"}), release: async () => undefined } as any, {} as any);
    draft = jest.spyOn(svc, "draft").mockResolvedValue({} as any);
  });
  it("prefills suggestions without verifying or writing any profile", async () => {
    const result = await svc.overview();
    expect(result.profile).toBeNull();
    expect(result.profileSuggestion).toMatchObject({firstName: "Aakash", lastName: "Vatsal", email: "", phone: "", zip: ""});
    expect(result.profileSuggestion?.facts.join(" ")).toContain("Frayto");
    expect(result.profileSuggestion).not.toHaveProperty("verifiedAt");
    expect(profile).toBeNull();
  });
  it("never overwrites an existing verified profile", async () => {
    profile = { firstName: "Existing", verifiedAt: new Date(), facts: ["Existing fact"] };
    const result = await svc.overview();
    expect(result.profileSuggestion).toBeNull();
    expect(result.profile).toBe(profile);
  });
  it("defaults safe preparation on, but respects explicit opt-outs and global gate", async () => {
    expect((await svc.overview()).settings).toMatchObject({scheduled: true, autoCv: true, live: false});
    env.CAREER_AUTO_CV_ENABLED = "false";
    expect((await svc.overview()).settings.autoCv).toBe(false);
    env.PERSONAL_OS_AUTOMATION_ENABLED = "false";
    expect((await svc.overview()).settings).toMatchObject({scheduled: false, autoCv: false});
  });
  it("does not generate CVs from an unverified suggestion", async () => {
    profile = {facts: ["Not yet approved"]}; selected = [{_id:"1",title:"CTO"}];
    await svc.scheduledDrafts();
    expect(draft).not.toHaveBeenCalled();
  });
  it("processes newly discovered jobs later the same day, reserving attempts first", async () => {
    profile = {verifiedAt: new Date(), facts: ["Approved"]};
    await svc.scheduledDrafts();
    expect(run).toBeNull();
    selected = [{_id:"1",title:"CTO"}];
    draft.mockImplementation(async (id) => { expect(run.attemptedJobIds).toContain(id); throw new Error("AI failed"); });
    await svc.scheduledDrafts();
    expect(run.state).toBe("partial");
    await svc.scheduledDrafts();
    expect(draft).toHaveBeenCalledTimes(1);
    selected.push({_id:"2",title:"Architect"});
    draft.mockResolvedValue({} as any);
    await svc.scheduledDrafts();
    expect(draft).toHaveBeenCalledTimes(2);
    expect(run.attemptedJobIds).toEqual(["1","2"]);
  });
  it("requires explicit verification when saving", async () => {
    await expect(svc.saveProfile({firstName:"Aakash",lastName:"Vatsal",facts:["Founder"]})).rejects.toThrow("Confirm");
    expect(profile).toBeNull();
  });
});
