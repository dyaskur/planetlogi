import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Building2, Trash2, UserPlus } from "lucide-react";
import { type AdminSchoolSummary } from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import {
  apiClient,
  currentSessionGeneration,
  isSchoolAdminSessionCurrent,
  useAccountScope,
  useAuthStore,
} from "../../auth/authStore";
import { ADMIN_APP_NAMESPACE } from "../../i18n/adminAppI18n";
import { schoolCreateErrorKey, staffAddErrorKey, staffRevokeErrorKey } from "./schoolErrors";
import { StaffCredentialModal, type CredentialModalData } from "./StaffCredentialModal";

const COMMON_TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
  "Asia/Singapore",
  "Asia/Kuala_Lumpur",
  "UTC",
];

type SchoolBanner =
  | { kind: "ok"; key: "admin.schoolCreatedSuccess"; name: string }
  | { kind: "err"; key: string };

type StaffBanner =
  | {
      kind: "ok";
      key: "admin.staffAddedNew" | "admin.staffAttachedExisting";
      role: "SCHOOL_ADMIN" | "TEACHER";
      email: string;
    }
  | { kind: "ok"; key: "admin.revokeStaffSuccess" }
  | { kind: "err"; key: string };

export function AdminSchoolsOnboarding({
  onProvisionedCredential,
}: {
  onProvisionedCredential?: (data: CredentialModalData) => void;
} = {}) {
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
  const [schoolMsg, setSchoolMsg] = useState<SchoolBanner | null>(null);

  // Add staff form state
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffDisplayName, setStaffDisplayName] = useState("");
  const [staffRole, setStaffRole] = useState<"SCHOOL_ADMIN" | "TEACHER">("SCHOOL_ADMIN");
  const [staffMsg, setStaffMsg] = useState<StaffBanner | null>(null);

  // Standalone fallback modal queue when rendered outside AdminCmsPage.
  const [localCredQueue, setLocalCredQueue] = useState<CredentialModalData[]>([]);
  const handleCloseLocalCred = useCallback(() => {
    setLocalCredQueue((prev) => prev.slice(1));
  }, []);

  const createInFlightRef = useRef(false);
  const addInFlightRef = useRef(false);
  const revokeInFlightRef = useRef(false);
  const createTokenRef = useRef(0);
  const addTokenRef = useRef(0);
  const revokeTokenRef = useRef(0);

  const schoolsQuery = useQuery({
    queryKey: ["admin-schools", scope],
    queryFn: () => apiClient.getAdminSchools(),
  });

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
      setLocalCredQueue([]);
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

  const createSchoolMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      token: number;
      gen: number;
      startScope: string;
      name: string;
      countryCode: string;
      timezone: string;
      rolloverMonth: number;
      rolloverDay: number;
      licenseSeats: number;
    }) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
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
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      return { stale: false as const, created };
    },
    onMutate: (vars) => {
      if (isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) setSchoolMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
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
        key: "admin.schoolCreatedSuccess",
        name: created.name,
      });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
      setSchoolMsg({ kind: "err", key: schoolCreateErrorKey(err) });
    },
    onSettled: (_data, _err, vars) => {
      if (createTokenRef.current === vars.token) {
        createInFlightRef.current = false;
        // Clear settled mutation variables and result from the observer cache immediately.
        queueMicrotask(() => {
          if (createTokenRef.current === vars.token) {
            createSchoolMut.reset();
          }
        });
      }
    },
  });

  const addMemberMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      token: number;
      gen: number;
      startScope: string;
      schoolId: string;
      schoolName: string;
      email: string;
      displayName: string;
      role: "SCHOOL_ADMIN" | "TEACHER";
    }) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      const res = await apiClient.addAdminSchoolMember(vars.schoolId, {
        email: vars.email,
        displayName: vars.displayName,
        role: vars.role,
      });
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      // Strip one-time password before returning so it never enters React Query's MutationCache.
      // Deliver through parent callback when mounted inside AdminCmsPage so switching tabs
      // while provisioning is in flight never drops the one-time credential dialog.
      const { tempPassword, ...sanitizedMember } = res;
      const hasTempPassword = Boolean(res.createdNew && tempPassword);
      if (hasTempPassword && tempPassword) {
        const modalData: CredentialModalData = {
          schoolName: vars.schoolName,
          member: { ...sanitizedMember, tempPassword },
        };
        if (onProvisionedCredential) {
          onProvisionedCredential(modalData);
        } else {
          setLocalCredQueue((prev) => [...prev, modalData]);
        }
      }
      return { stale: false as const, member: sanitizedMember, hasTempPassword };
    },
    onMutate: (vars) => {
      if (isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) setStaffMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
      const { member, hasTempPassword } = result;
      setStaffEmail("");
      setStaffDisplayName("");
      setStaffMsg({
        kind: "ok",
        key: hasTempPassword ? "admin.staffAddedNew" : "admin.staffAttachedExisting",
        role: member.role,
        email: member.email,
      });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "err", key: staffAddErrorKey(err) });
    },
    onSettled: (_data, _err, vars) => {
      if (addTokenRef.current === vars.token) {
        addInFlightRef.current = false;
        queueMicrotask(() => {
          if (addTokenRef.current === vars.token) {
            addMemberMut.reset();
          }
        });
      }
    },
  });

  const revokeMemberMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      token: number;
      gen: number;
      startScope: string;
      schoolId: string;
      userId: string;
    }) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      await apiClient.revokeAdminSchoolMember(vars.schoolId, vars.userId);
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) {
        return { stale: true as const };
      }
      return { stale: false as const };
    },
    onMutate: (vars) => {
      if (isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) setStaffMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "ok", key: "admin.revokeStaffSuccess" });
      void qc.invalidateQueries({ queryKey: ["admin-schools", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSchoolAdminSessionCurrent(vars.gen, vars.startScope)) return;
      setStaffMsg({ kind: "err", key: staffRevokeErrorKey(err) });
    },
    onSettled: (_data, _err, vars) => {
      if (revokeTokenRef.current === vars.token) {
        revokeInFlightRef.current = false;
        queueMicrotask(() => {
          if (revokeTokenRef.current === vars.token) {
            revokeMemberMut.reset();
          }
        });
      }
    },
  });

  return (
    <div className="min-w-0 space-y-6">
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
        <GalaxyCard className="min-w-0 space-y-4">
          <h3 className="text-base font-extrabold text-white">
            {t("admin.createSchoolHeading")}
          </h3>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (createInFlightRef.current) return;
              createInFlightRef.current = true;
              const token = ++createTokenRef.current;
              createSchoolMut.mutate({
                token,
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
                className={`min-w-0 rounded-lg px-3 py-2 text-xs font-semibold [overflow-wrap:anywhere] ${
                  schoolMsg.kind === "ok"
                    ? "bg-emerald-950/60 text-emerald-200"
                    : "bg-rose-950/60 text-rose-200"
                }`}
              >
                {schoolMsg.kind === "ok"
                  ? t(schoolMsg.key, { name: schoolMsg.name })
                  : t(schoolMsg.key)}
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
        <GalaxyCard className="min-w-0 space-y-3">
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
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 font-bold text-white [overflow-wrap:anywhere]">
                        {sc.name}
                      </span>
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
        <GalaxyCard className="min-w-0 space-y-4">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h3 className="flex min-w-0 items-start gap-2 text-base font-extrabold text-white">
              <UserPlus className="mt-1 h-4 w-4 shrink-0 text-emerald-300" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t("admin.addStaffHeading")} — {activeSchool.name}
              </span>
            </h3>
          </div>

          <form
            className="grid gap-3 md:grid-cols-4 md:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!activeSchool || addInFlightRef.current) return;
              addInFlightRef.current = true;
              const token = ++addTokenRef.current;
              addMemberMut.mutate({
                token,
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
              className={`min-w-0 rounded-lg px-3 py-2 text-xs font-semibold [overflow-wrap:anywhere] ${
                staffMsg.kind === "ok"
                  ? "bg-emerald-950/60 text-emerald-200"
                  : "bg-rose-950/60 text-rose-200"
              }`}
            >
              {staffMsg.kind === "err"
                ? t(staffMsg.key)
                : staffMsg.key === "admin.revokeStaffSuccess"
                  ? t(staffMsg.key)
                  : t(staffMsg.key, {
                      role:
                        staffMsg.role === "SCHOOL_ADMIN"
                          ? t("admin.roleSchoolAdmin")
                          : t("admin.roleTeacher"),
                      email: staffMsg.email,
                    })}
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
                          onClick={() => {
                            if (revokeInFlightRef.current) return;
                            revokeInFlightRef.current = true;
                            const token = ++revokeTokenRef.current;
                            revokeMemberMut.mutate({
                              token,
                              gen: currentSessionGeneration(),
                              startScope: scope,
                              schoolId: activeSchool.id,
                              userId: m.userId,
                            });
                          }}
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

      {!onProvisionedCredential ? (
        <StaffCredentialModal
          credModal={localCredQueue[0] ?? null}
          onClose={handleCloseLocalCred}
        />
      ) : null}
    </div>
  );
}
