// Admin password reset must never fall back to a shared default password.
import { describe, it, expect, vi } from "vitest";

const findUserById = vi.fn().mockResolvedValue({ id: 1 });
const updateUserPassword = vi.fn().mockResolvedValue(1);
vi.mock("../db/empcloud", () => ({
  findUserById,
  updateUserPassword,
  findUserByEmail: vi.fn(),
  findOrgById: vi.fn(),
}));
vi.mock("../db/adapters", () => ({ getDB: vi.fn(() => ({})) }));

const { AuthService } = await import("../services/auth.service");

describe("AuthService.adminResetPassword", () => {
  it("rejects an empty or short password instead of using a default", async () => {
    const svc = new AuthService();
    await expect(svc.adminResetPassword(1, "")).rejects.toThrow("at least 8");
    await expect(svc.adminResetPassword(1, "short")).rejects.toThrow("at least 8");
    expect(updateUserPassword).not.toHaveBeenCalled();
  });

  it("sets an explicit 8+ character password", async () => {
    await new AuthService().adminResetPassword(1, "newpass12");
    expect(updateUserPassword).toHaveBeenCalledOnce();
  });
});
