import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Building2,
  Check,
  Copy,
  KeyRound,
  Printer,
  Trash2,
  UserPlus,
} from "lucide-react";
import {
  type AdminSchoolMemberResult,
  type AdminSchoolSummary,
} from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import {
  apiClient,
  currentSessionGeneration,
  isSessionCurrent,
  useAccountScope,
  useAuthStore,
} from "../../auth/authStore";
import { ADMIN_APP_NAMESPACE } from "../../i18n/adminAppI18n";
import { schoolCreateErrorKey, staffAddErrorKey, staffRevokeErrorKey } from "./schoolErrors";

interface CredentialModalData {
  schoolName: string;
  member: AdminSchoolMemberResult;
}

const COMMON_TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "Asia/Singapore",
  "Asia/Kuala_Lumpur",
  "UTC",
];

export function AdminSchoolsOnboarding() {
  const { t } = useTranslation(["teacher-admin", ADMIN_APP_NAMESPACE]);
  const qc = useQueryClient();
  const scope = useAccountScope();
  const sessionExpired = useAuthStore((s) => s.sessionExpired);

  // Create school form state
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("ID");
  const [timezone, setTimezone] = useState("Asia/Jakarta");
  const [rolloverMonth, setRolloverMonth] = useState(7);
  const [rolloverDay, setRolloverDay] = useState(1);
  const [licenseSeats, setLicenseSeats] = useState(100);
  const [schoolMsg, setSchoolMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Add staff form state
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffDisplayName, setStaffDisplayName] = useState("");
  const [staffRole, setStaffRole] = useState<"SCHOOL_ADMIN" | "TEACHER">("SCHOOL_ADMIN");
  const [staffMsg, setStaffMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // One-time credential dialog state
  const [credModal, setCredModal] = useState<CredentialModalData | null>(null);
  const [copied, setCopied] = useState(false);

  const schoolsQuery = useQuery({
    queryKey: ["admin-schools", scope],
    queryFn: () => apiClient.getAdminSchools(),
  });

  const credDialogRef = useRef<HTMLDivElement | null>(null);
  const schools: AdminSchoolSummary[] = schoolsQuery.data?.schools ?? [];
  const activeSchool =
    selectedSchoolId === ""
      ? (schools[0] ?? null)
      : (schools.find((s) => s.id === selectedSchoolId) ?? null);

  const [trackedScope, setTrackedScope] = useState(scope);
  const [trackedExpired, setTrackedExpired] = useState(sessionExpired);
  if (trackedScope !== scope || trackedExpired !== sessionExpired) {
    const scopeChanged = trackedScope !== scope;
    setTrackedScope(scope);
    setTrackedExpired(sessionExpired);
    if (scopeChanged || sessionExpired) {
      setCredModal(null);
      setCopied(false);
      setSchoolMsg(null);
      setStaffMsg(null);
    }
    if (scopeChanged) {
      setSelectedSchoolId("");
      setName("");
      setStaffEmail("");
      setStaffDisplayName("");
    }
  }

  useEffect(() => {
    if (!credModal) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    credDialogRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCredModal(null);
        setCopied(false);
        return;
      }
      if (e.key === "Tab" && credDialogRef.current) {
        const focusables = credDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && (document.activeElement === first || document.activeElement === credDialogRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [credModal]);

  const createSchoolMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      name: string;
      countryCode: string;
      timezone: string;
      rolloverMonth: number;
      rolloverDay: number;
      licenseSeats: number;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      const created = await apiClient.createAdminSchool({
        name: vars.name,
        countryCode: vars.countryCode,
        timezone: vars.timezone,
        rolloverMonth: vars.rolloverMonth,
        rolloverDay: vars.rolloverDay,
        licenseSeats: vars.licenseSeats,
      });
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      return { stale: false as const, created };
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setSchoolMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      const { created } = result;
      setName("");
      qc.setQueryData<{ schools: AdminSchoolSummary[] }>(["admin-schools", vars.startScope], (prev) => {
        const existing = prev?.schools ?? [];
        if (existing.some((s) => s.id === created.id)) return prev;
        return { schools: [...existing, created] };
      });
      setSelectedSchoolId(created.id);
      setSchoolMsg({
        kind: "ok",
        text: t("admin.schoolCreatedSuccess", { name: created.name }),
      });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setSchoolMsg({ kind: "err", text: t(schoolCreateErrorKey(err)) });
    },
  });

  const addMemberMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      schoolId: string;
      schoolName: string;
      email: string;
      displayName: string;
      role: "SCHOOL_ADMIN" | "TEACHER";
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      const res = await apiClient.addAdminSchoolMember(vars.schoolId, {
        email: vars.email,
        displayName: vars.displayName,
        role: vars.role,
      });
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      // Strip one-time password before returning so it never enters React Query's MutationCache.
      const { tempPassword, ...sanitizedMember } = res;
      const hasTempPassword = Boolean(res.createdNew && tempPassword);
      if (hasTempPassword && tempPassword) {
        setCopied(false);
        setCredModal({ schoolName: vars.schoolName, member: { ...sanitizedMember, tempPassword } });
      }
      return { stale: false as const, member: sanitizedMember, hasTempPassword };
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStaffMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      const { member, hasTempPassword } = result;
      setStaffEmail("");
      setStaffDisplayName("");
      const roleLabel =
        member.role === "SCHOOL_ADMIN"
          ? t("admin.roleSchoolAdmin")
          : t("admin.roleTeacher");
      setStaffMsg({
        kind: "ok",
        text: hasTempPassword
          ? t("admin.staffAddedNew", { role: roleLabel, email: member.email })
          : t("admin.staffAttachedExisting", { role: roleLabel, email: member.email }),
      });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "err", text: t(staffAddErrorKey(err)) });
    },
  });

  const revokeMemberMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      schoolId: string;
      userId: string;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      await apiClient.revokeAdminSchoolMember(vars.schoolId, vars.userId);
      if (!isSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      return { stale: false as const };
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStaffMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "ok", text: t("admin.revokeStaffSuccess") });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "err", text: t(staffRevokeErrorKey(err)) });
    },
  });

  async function handleCopyPassword() {
    const pw = credModal?.member.tempPassword;
    if (!pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <Building2 className="h-5 w-5 text-indigo-300" />
          <span>{t("admin.schoolsTitle")}</span>
        </h2>
        <p className="text-sm text-slate-300">{t("admin.schoolsSubtitle")}</p>
      </div>

      {schoolsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/50 bg-rose-950/50 px-4 py-3 text-sm text-rose-100"
        >
          <span>{t("admin.schoolsLoadError")}</span>
          <button
            type="button"
            className="min-h-11 px-3 font-semibold underline cursor-pointer"
            onClick={() => void schoolsQuery.refetch()}
          >
            {t("admin.retry")}
          </button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Create School Form */}
        <GalaxyCard className="space-y-4">
          <h3 className="text-base font-extrabold text-white">
            {t("admin.createSchoolHeading")}
          </h3>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createSchoolMut.mutate({
                gen: currentSessionGeneration(),
                startScope: scope,
                name: name.trim(),
                countryCode: countryCode.trim().toUpperCase(),
                timezone: timezone.trim(),
                rolloverMonth: Number(rolloverMonth),
                rolloverDay: Number(rolloverDay),
                licenseSeats: Number(licenseSeats),
              });
            }}
          >
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-slate-200">
                {t("admin.schoolNameLabel")}
              </span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("admin.schoolNamePlaceholder")}
                className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-slate-200">
                  {t("admin.countryCodeLabel")}
                </span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={2}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 uppercase text-white"
                />
              </label>

              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-slate-200">
                  {t("admin.timezoneLabel")}
                </span>
                <input
                  list="planetlogi-school-tz"
                  type="text"
                  required
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
                />
                <datalist id="planetlogi-school-tz">
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-slate-200">
                  {t("admin.rolloverMonthLabel")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={rolloverMonth}
                  onChange={(e) => setRolloverMonth(Number(e.target.value))}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-slate-200">
                  {t("admin.rolloverDayLabel")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={rolloverDay}
                  onChange={(e) => setRolloverDay(Number(e.target.value))}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-slate-200">
                  {t("admin.licenseSeatsLabel")}
                </span>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={licenseSeats}
                  onChange={(e) => setLicenseSeats(Number(e.target.value))}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
                />
              </label>
            </div>

            {schoolMsg ? (
              <p
                role={schoolMsg.kind === "err" ? "alert" : "status"}
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                  schoolMsg.kind === "ok"
                    ? "bg-emerald-950/60 text-emerald-200"
                    : "bg-rose-950/60 text-rose-200"
                }`}
              >
                {schoolMsg.text}
              </p>
            ) : null}

            <GalaxyButton
              type="submit"
              disabled={createSchoolMut.isPending || name.trim().length < 2}
              className="min-h-11"
            >
              {createSchoolMut.isPending
                ? t("admin.creatingSchool")
                : t("admin.createSchoolBtn")}
            </GalaxyButton>
          </form>
        </GalaxyCard>

        {/* Schools List */}
        <GalaxyCard className="space-y-3 overflow-x-auto">
          {schools.length === 0 ? (
            <p className="text-sm text-slate-300">{t("admin.schoolsEmpty")}</p>
          ) : (
            <div className="space-y-2">
              {schools.map((sc) => {
                const isSelected = activeSchool?.id === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setSelectedSchoolId(sc.id)}
                    className={`w-full min-h-11 rounded-xl border p-3 text-left transition cursor-pointer ${
                      isSelected
                        ? "border-indigo-400 bg-indigo-950/50"
                        : "border-white/10 bg-[#0F1733]/70 hover:border-white/25"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-white">{sc.name}</span>
                      <span className="text-xs font-semibold text-indigo-200">
                        {sc.countryCode} · {sc.timezone}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
                      <span>
                        {t("admin.colClassrooms")}: {sc.classroomCount}
                      </span>
                      <span>
                        {t("admin.colStudents")}: {sc.studentCount}
                      </span>
                      <span>
                        {t("admin.colStaff")}: {sc.staffCount}
                      </span>
                      <span>
                        {t("admin.colSeats")}: {sc.licenseSeats}
                      </span>
                      <span>
                        {t("admin.colRollover")}:{" "}
                        {String(sc.rolloverMonth).padStart(2, "0")}-
                        {String(sc.rolloverDay).padStart(2, "0")}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </GalaxyCard>
      </div>

      {/* Selected School Staff Management */}
      {activeSchool ? (
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
              <UserPlus className="h-4 w-4 text-emerald-300" />
              <span>
                {t("admin.addStaffHeading")} — {activeSchool.name}
              </span>
            </h3>
          </div>

          <form
            className="grid gap-3 md:grid-cols-4 md:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!activeSchool) return;
              addMemberMut.mutate({
                gen: currentSessionGeneration(),
                startScope: scope,
                schoolId: activeSchool.id,
                schoolName: activeSchool.name,
                email: staffEmail.trim(),
                displayName: staffDisplayName.trim(),
                role: staffRole,
              });
            }}
          >
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-slate-200">
                {t("admin.staffEmailLabel")}
              </span>
              <input
                type="email"
                required
                disabled={addMemberMut.isPending}
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-slate-200">
                {t("admin.staffDisplayNameLabel")}
              </span>
              <input
                type="text"
                disabled={addMemberMut.isPending}
                value={staffDisplayName}
                onChange={(e) => setStaffDisplayName(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-slate-200">
                {t("admin.staffRoleLabel")}
              </span>
              <select
                value={staffRole}
                onChange={(e) =>
                  setStaffRole(e.target.value as "SCHOOL_ADMIN" | "TEACHER")
                }
                className="min-h-11 w-full rounded-xl border border-white/15 bg-[#0F1733] px-3 text-white"
              >
                <option value="SCHOOL_ADMIN">{t("admin.roleSchoolAdmin")}</option>
                <option value="TEACHER">{t("admin.roleTeacher")}</option>
              </select>
            </label>

            <GalaxyButton
              type="submit"
              disabled={addMemberMut.isPending || !staffEmail.trim()}
              className="min-h-11"
            >
              {addMemberMut.isPending
                ? t("admin.addingStaff")
                : t("admin.addStaffBtn")}
            </GalaxyButton>
          </form>

          {staffMsg ? (
            <p
              role={staffMsg.kind === "err" ? "alert" : "status"}
              className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                staffMsg.kind === "ok"
                  ? "bg-emerald-950/60 text-emerald-200"
                  : "bg-rose-950/60 text-rose-200"
              }`}
            >
              {staffMsg.text}
            </p>
          ) : null}

          {activeSchool.staff.length === 0 ? (
            <p className="text-sm text-slate-300">{t("admin.noStaffYet")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                    <th className="py-2 pr-3">{t("admin.staffDisplayNameLabel")}</th>
                    <th className="py-2 pr-3">{t("admin.staffEmailLabel")}</th>
                    <th className="py-2 pr-3">{t("admin.staffRoleLabel")}</th>
                    <th className="py-2 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeSchool.staff.map((m) => (
                    <tr key={m.userId}>
                      <td className="py-2 pr-3 font-semibold text-white">
                        {m.displayName}
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{m.email}</td>
                      <td className="py-2 pr-3">
                        <span className="rounded-full bg-indigo-900/70 px-2.5 py-0.5 text-xs font-bold text-indigo-100">
                          {m.role === "SCHOOL_ADMIN"
                            ? t("admin.roleSchoolAdmin")
                            : t("admin.roleTeacher")}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          disabled={revokeMemberMut.isPending}
                          onClick={() =>
                            revokeMemberMut.mutate({
                              gen: currentSessionGeneration(),
                              startScope: scope,
                              schoolId: activeSchool.id,
                              userId: m.userId,
                            })
                          }
                          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-xs font-bold text-rose-300 hover:bg-rose-950/60 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t("admin.revokeStaffBtn")}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GalaxyCard>
      ) : null}

      {/* One-time printable/copyable staff credential modal */}
      {credModal ? (
        <div
          ref={credDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="staff-cred-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 outline-none"
        >
          <GalaxyCard className="w-full max-w-md space-y-4 border border-amber-400/40 bg-[#131C3E]">
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" />
              <div className="space-y-1">
                <h3
                  id="staff-cred-title"
                  className="text-lg font-extrabold text-white"
                >
                  {t("admin.credentialModalTitle")}
                </h3>
                <p className="text-xs font-semibold text-amber-200">
                  {t("admin.credentialModalWarning")}
                </p>
              </div>
            </div>

            <dl className="space-y-2 rounded-xl border border-white/10 bg-[#0B1229] p-4 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">{t("admin.credentialLabelSchool")}</dt>
                <dd className="font-semibold text-white">{credModal.schoolName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">{t("admin.credentialLabelName")}</dt>
                <dd className="font-semibold text-white">{credModal.member.displayName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">{t("admin.credentialLabelEmail")}</dt>
                <dd className="font-semibold text-white">{credModal.member.email}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">{t("admin.credentialLabelRole")}</dt>
                <dd className="font-semibold text-indigo-200">
                  {credModal.member.role === "SCHOOL_ADMIN"
                    ? t("admin.roleSchoolAdmin")
                    : t("admin.roleTeacher")}
                </dd>
              </div>
              <div className="flex flex-col gap-1 border-t border-white/10 pt-2">
                <dt className="text-xs uppercase text-slate-400">
                  {t("admin.credentialLabelTempPassword")}
                </dt>
                <dd
                  data-testid="staff-temp-password"
                  className="select-all rounded-lg bg-[#162044] px-3 py-2 font-mono text-base font-bold tracking-wider text-amber-200"
                >
                  {credModal.member.tempPassword}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2 print:hidden">
              <button
                type="button"
                onClick={() => void handleCopyPassword()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? t("admin.copiedBtn") : t("admin.copyPasswordBtn")}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-700 px-4 text-sm font-bold text-white cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>{t("admin.printSlipBtn")}</span>
              </button>
              <GalaxyButton
                type="button"
                onClick={() => {
                  setCredModal(null);
                  setCopied(false);
                }}
                className="ml-auto min-h-11"
              >
                {t("admin.closeModalBtn")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        </div>
      ) : null}
    </div>
  );
}
