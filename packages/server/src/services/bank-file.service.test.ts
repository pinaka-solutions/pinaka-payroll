import { describe, it, expect, vi, beforeEach } from "vitest";

// Payroll DB (runs, payslips, profiles) and EmpCloud DB (orgs, users) are both mocked.
vi.mock("../db/adapters", () => ({ getDB: vi.fn() }));
const users: Record<number, any> = {};
vi.mock("../db/empcloud", () => ({
  getEmpCloudDB: () => (table: string) => ({
    where: ({ id }: { id: number }) => ({
      first: async () => (table === "users" ? users[id] : { id, name: "Acme Corp" }),
    }),
  }),
}));

import { BankFileService } from "./bank-file.service";
import { getDB } from "../db/adapters";

const run = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  status: "approved",
  month: 3,
  year: 2026,
  pay_date: new Date(2026, 2, 31),
  ...over,
});
const bank = (accountNumber: string, ifscCode: string) => ({
  bank_details: { accountNumber, ifscCode },
});

describe("BankFileService — generateBankFile", () => {
  let service: BankFileService;
  let db: any;
  let profiles: Record<number, any>;

  // payslips: [empcloud_user_id, net_pay]
  function setup(runRow: any, payslips: Array<[number, number | string]>) {
    db.findOne.mockImplementation(async (table: string, where: any) =>
      table === "payroll_runs" ? runRow : (profiles[where.empcloud_user_id] ?? null),
    );
    db.findMany.mockResolvedValue({
      data: payslips.map(([uid, net]) => ({ empcloud_user_id: uid, net_pay: net })),
      total: payslips.length,
    });
  }

  beforeEach(() => {
    db = { findOne: vi.fn(), findMany: vi.fn() };
    vi.mocked(getDB).mockReturnValue(db);
    service = new BankFileService();
    for (const k of Object.keys(users)) delete users[+k];
    users[1] = { first_name: "Asha", last_name: "Rao", email: "asha@acme.in", emp_code: "E1" };
    users[2] = {
      first_name: "Suresh",
      last_name: "Rao, Jr",
      email: "suresh@acme.in",
      emp_code: "E2",
    };
    users[3] = { first_name: "Big", last_name: "Earner", email: "big@acme.in", emp_code: "E3" };
    profiles = {
      1: bank("123456789012", "HDFC0001234"),
      2: bank("987654321", "icic0005678"),
      3: bank("111122223333", "SBIN0000001"),
    };
  });

  it("throws 404 when the run is not found", async () => {
    setup(null, []);
    await expect(service.generateBankFile("bad-id", "1")).rejects.toThrow("Payroll run not found");
  });

  it("refuses runs that are not approved or paid", async () => {
    setup(run({ status: "draft" }), []);
    await expect(service.generateBankFile("r1", "1")).rejects.toThrow("approved/paid");
  });

  it("writes the NEFT header and one CRLF row per valid payslip", async () => {
    setup(run(), [
      [1, 50000],
      [2, 75000.5],
    ]);
    const { content, filename, summary } = await service.generateBankFile("r1", "1");
    const lines = content.split("\r\n");

    expect(filename).toBe("bank-transfer-PAYMAR2026-2emp.csv");
    expect(lines[0]).toBe(
      "Sr No,Transaction Type,Beneficiary Name,Beneficiary Account,IFSC,Amount,Value Date,Beneficiary Email,Beneficiary Code,Remarks",
    );
    expect(lines[1]).toMatch(
      /^1,NEFT,Asha Rao,123456789012,HDFC0001234,50000(\.00)?,31-03-2026,asha@acme.in,E1,SAL-March-2026$/,
    );
    // Comma in a name is quoted; IFSC is upper-cased.
    expect(lines[2]).toContain('"Suresh Rao, Jr",987654321,ICIC0005678');
    expect(lines).toHaveLength(3);
    expect(summary).toMatchObject({ totalEmployees: 2, totalAmount: 125000.5, skipped: [] });
  });

  it("uses RTGS from ₹2,00,000", async () => {
    setup(run({ status: "paid" }), [[3, 200000]]);
    const { content } = await service.generateBankFile("r1", "1");
    expect(content.split("\r\n")[1]).toMatch(/^1,RTGS,Big Earner,/);
  });

  it("skips rows with bad bank details or pay and reports why", async () => {
    profiles[1] = bank("12345", "HDFC0001234"); // account too short
    profiles[2] = bank("987654321", "BAD"); // invalid IFSC
    setup(run(), [
      [1, 50000],
      [2, 50000],
      [3, 0],
    ]);
    const { content, summary } = await service.generateBankFile("r1", "1");

    expect(content.split("\r\n")).toHaveLength(1); // header only
    expect(summary.totalEmployees).toBe(0);
    expect(summary.skipped.map((s) => s.reason)).toEqual([
      expect.stringContaining("Invalid account number"),
      expect.stringContaining("Invalid IFSC"),
      expect.stringContaining("Net pay is zero"),
    ]);
  });

  it("parses bank_details stored as a JSON string", async () => {
    profiles[1] = {
      bank_details: JSON.stringify({ accountNumber: "123456789012", ifscCode: "HDFC0001234" }),
    };
    setup(run(), [[1, 1000]]);
    const { summary } = await service.generateBankFile("r1", "1");
    expect(summary.totalEmployees).toBe(1);
  });
});
