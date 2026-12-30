// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { AssignmentsPage } from "./AssignmentsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  useAuthStore.getState().setUser(null);
  vi.restoreAllMocks();
});

async function renderPage(
  props?: Partial<Parameters<typeof AssignmentsPage>[0]>,
  queryClient?: QueryClient
): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <AssignmentsPage locale="en" {...props} />,
    }),
    history: createMemoryHistory(),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={qc}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

it("shows an empty state with Training and Daily Orbit next steps when there are no assignments", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "student-1", role: "STUDENT", grade: 3 } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [],
  } as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getAssignments").mockResolvedValue({
    assignments: [],
  } as Awaited<ReturnType<typeof apiClient.getAssignments>>);

  const container = await renderPage();

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.portals.assignments.emptyTitle)
  );
  expect(container.textContent).toContain(resources.en.portals.assignments.emptyBody);

  const trainingLink = container.querySelector<HTMLAnchorElement>('a[href="/en/training"]');
  const orbitLink = container.querySelector<HTMLAnchorElement>('a[href="/en/daily-orbit"]');
  expect(trainingLink?.textContent).toContain(resources.en.portals.assignments.emptyTrainingCta);
  expect(orbitLink?.textContent).toContain(resources.en.portals.assignments.emptyDailyOrbitCta);
  expect(trainingLink?.className).toContain("min-h-11");
  expect(orbitLink?.className).toContain("min-h-11");
});

it("requires explicit child selection when initialChildId is no longer linked", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT", grade: 0 } as User);
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: [
      {
        studentId: "child-alya",
        firstName: "Alya",
        displayName: "Alya",
        grade: 3,
        loginId: "alya3",
        curriculum: "KURIKULUM_MERDEKA",
        schoolName: "SD Bintang",
        isSchoolManaged: false,
      },
    ],
  } as unknown as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getAssignments").mockResolvedValue({
    assignments: [],
  } as Awaited<ReturnType<typeof apiClient.getAssignments>>);
  vi.spyOn(apiClient, "getSkills").mockResolvedValue({
    skills: [
      {
        code: "frac-compare",
        templateCode: "frac-compare",
        name: "Compare Fractions",
        proficiencyTier: "BEGINNING",
        proficiencyPct: 40,
      },
    ],
  } as unknown as Awaited<ReturnType<typeof apiClient.getSkills>>);

  const container = await renderPage({
    portalMode: "parent",
    initialOpenBuilder: true,
    initialSkillCode: "frac-compare",
    initialChildId: "child-unlinked",
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.portals.assignments.requestedChildUnavailable)
  );
  const assignBtn = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(resources.en.portals.assignments.assignNow)
  );
  expect(assignBtn?.hasAttribute("disabled")).toBe(true);

  const childSelect = container.querySelector<HTMLSelectElement>(
    'select option[value="child-alya"]'
  )?.parentElement as HTMLSelectElement;
  await act(async () => {
    childSelect.value = "child-alya";
    childSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Assigning to Alya (Grade 3)")
  );
});

it("does not fall back to a cached first child when initialChildId is missing and refetch fails", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT", grade: 0 } as User);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["profile-children", "parent-1"], {
    children: [
      {
        studentId: "child-alya",
        firstName: "Alya",
        displayName: "Alya",
        grade: 3,
        loginId: "alya3",
        curriculum: "KURIKULUM_MERDEKA",
        schoolName: "SD Bintang",
        isSchoolManaged: false,
      },
    ],
  });
  vi.spyOn(apiClient, "getProfileChildren").mockRejectedValue(new Error("network error"));
  vi.spyOn(apiClient, "getAssignments").mockResolvedValue({
    assignments: [],
  } as Awaited<ReturnType<typeof apiClient.getAssignments>>);

  const container = await renderPage(
    {
      portalMode: "parent",
      initialOpenBuilder: true,
      initialSkillCode: "frac-compare",
      initialChildId: "child-unlinked",
    },
    qc
  );

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.portals.assignments.requestedChildUnavailable)
  );
  const assignBtn = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(resources.en.portals.assignments.assignNow)
  );
  expect(assignBtn?.hasAttribute("disabled")).toBe(true);
});

it("requires re-selection instead of falling back to children[0] when a manually selected child is unlinked", async () => {
  type User = NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  useAuthStore.getState().setUser({ id: "parent-1", role: "PARENT", grade: 0 } as User);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const twoChildren = [
    {
      studentId: "child-alya",
      firstName: "Alya",
      displayName: "Alya",
      grade: 3,
      loginId: "alya3",
      curriculum: "KURIKULUM_MERDEKA",
      schoolName: "SD Bintang",
      isSchoolManaged: false,
    },
    {
      studentId: "child-bima",
      firstName: "Bima",
      displayName: "Bima",
      grade: 4,
      loginId: "bima4",
      curriculum: "KURIKULUM_MERDEKA",
      schoolName: "SD Bintang",
      isSchoolManaged: false,
    },
  ];
  vi.spyOn(apiClient, "getProfileChildren").mockResolvedValue({
    children: twoChildren,
  } as unknown as Awaited<ReturnType<typeof apiClient.getProfileChildren>>);
  vi.spyOn(apiClient, "getAssignments").mockResolvedValue({
    assignments: [],
  } as Awaited<ReturnType<typeof apiClient.getAssignments>>);
  vi.spyOn(apiClient, "getSkills").mockResolvedValue({
    skills: [
      {
        code: "frac-compare",
        templateCode: "frac-compare",
        name: "Compare Fractions",
        proficiencyTier: "BEGINNING",
        proficiencyPct: 40,
      },
    ],
  } as unknown as Awaited<ReturnType<typeof apiClient.getSkills>>);
  const createSpy = vi
    .spyOn(apiClient, "createCustomAssignment")
    .mockResolvedValue({ assignmentId: "a-1" } as unknown as Awaited<
      ReturnType<typeof apiClient.createCustomAssignment>
    >);

  const container = await renderPage(
    {
      portalMode: "parent",
      initialOpenBuilder: true,
    },
    qc
  );

  await vi.waitFor(() =>
    expect(container.querySelector('select option[value="child-bima"]')).not.toBeNull()
  );
  const childSelect = container.querySelector<HTMLSelectElement>(
    'select option[value="child-bima"]'
  )!.parentElement as HTMLSelectElement;
  await act(async () => {
    childSelect.value = "child-bima";
    childSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Compare Fractions")
  );
  const skillCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  await act(async () => {
    skillCheckbox.click();
  });

  // Remove child-bima from the children query result.
  await act(async () => {
    qc.setQueryData(["profile-children", "parent-1"], {
      children: [twoChildren[0]!],
    });
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.portals.assignments.requestedChildUnavailable)
  );
  const assignBtn = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(resources.en.portals.assignments.assignNow)
  );
  expect(assignBtn?.hasAttribute("disabled")).toBe(true);
  expect(createSpy).not.toHaveBeenCalled();

  // Explicit selection of child-alya clears the warning; re-selecting a skill enables submission for child-alya.
  const reselect = container.querySelector<HTMLSelectElement>(
    'select option[value="child-alya"]'
  )!.parentElement as HTMLSelectElement;
  await act(async () => {
    reselect.value = "child-alya";
    reselect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.textContent).not.toContain(
    resources.en.portals.assignments.requestedChildUnavailable
  );
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Compare Fractions")
  );
  const recheckedBox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  await act(async () => {
    recheckedBox.click();
  });
  expect(assignBtn?.hasAttribute("disabled")).toBe(false);
  await act(async () => {
    assignBtn!.click();
  });
  await vi.waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
  expect(createSpy).toHaveBeenCalledWith(
    expect.objectContaining({ studentId: "child-alya", templateCodes: ["frac-compare"] })
  );
});
