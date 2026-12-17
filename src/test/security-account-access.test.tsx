import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { createTempAccountsHandler } from "../../supabase/functions/admin-temp-accounts/handler";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), signOut: vi.fn().mockResolvedValue({}) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "account" }, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, auth: { signOut: mocks.signOut } } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/private"]}><Routes>
    <Route path="/private" element={<ProtectedRoute><div>Private records</div></ProtectedRoute>} />
    <Route path="/auth" element={<div>Sign in required</div>} />
  </Routes></MemoryRouter></QueryClientProvider>);
  return client;
}

describe("account access", () => {
  it("allows an approved, unexpired account", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    renderGate();
    expect(await screen.findByText("Private records")).toBeInTheDocument();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it.each(["approval revoked", "temporary account expired"])("blocks when %s", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    renderGate();
    expect(await screen.findByText("Sign in required")).toBeInTheDocument();
    expect(screen.queryByText("Private records")).not.toBeInTheDocument();
    expect(mocks.signOut).toHaveBeenCalled();
  });
  it("withdraws access when a previously active account is revoked", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const client = renderGate();
    await screen.findByText("Private records");
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    await client.invalidateQueries({ queryKey: ["account-active"] });
    await waitFor(() => expect(screen.getByText("Sign in required")).toBeInTheDocument());
  });
  it("fails closed if the access check fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("unavailable") });
    renderGate();
    expect(await screen.findByText("Sign in required")).toBeInTheDocument();
  });
});

describe("temporary-account cleanup authorization", () => {
  function setup(role: boolean, active = true, authenticated = true) {
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    const chain: any = { select: vi.fn(() => chain), not: vi.fn(() => chain), lte: vi.fn().mockResolvedValue({ data: [{ user_id: "expired" }] }), eq: vi.fn(() => chain), maybeSingle: vi.fn().mockResolvedValue({ data: null }) };
    const admin = { from: vi.fn(() => chain), auth: { admin: { deleteUser } } };
    const caller = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: authenticated ? { id: "caller" } : null }, error: null }) }, rpc: vi.fn(async (name) => ({ data: name === "has_role" ? role : active, error: null })) };
    const createClient = vi.fn((...args) => args.length === 3 ? caller : admin);
    const handler = createTempAccountsHandler(createClient, {}, () => "test-only");
    return { handler, createClient, deleteUser };
  }
  const request = (auth = true) => new Request("https://example.invalid", { method: "POST", headers: auth ? { Authorization: "Bearer test-only" } : {}, body: JSON.stringify({ action: "cleanup" }) });
  it("rejects anonymous cleanup before creating a privileged client", async () => {
    const s = setup(true);
    expect((await s.handler(request(false))).status).toBe(401);
    expect(s.createClient).not.toHaveBeenCalled();
    expect(s.deleteUser).not.toHaveBeenCalled();
  });
  it("rejects invalid sessions", async () => {
    const s = setup(true, true, false);
    expect((await s.handler(request())).status).toBe(401);
    expect(s.deleteUser).not.toHaveBeenCalled();
  });
  it("rejects non-administrators", async () => {
    const s = setup(false);
    expect((await s.handler(request())).status).toBe(403);
    expect(s.createClient).toHaveBeenCalledTimes(1);
    expect(s.deleteUser).not.toHaveBeenCalled();
  });
  it("rejects revoked or expired administrators", async () => {
    const s = setup(true, false);
    expect((await s.handler(request())).status).toBe(403);
    expect(s.deleteUser).not.toHaveBeenCalled();
  });
  it("allows an active administrator to delete expired non-admin accounts", async () => {
    const s = setup(true);
    const response = await s.handler(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, removed: 1 });
    expect(s.deleteUser).toHaveBeenCalledWith("expired");
  });
});