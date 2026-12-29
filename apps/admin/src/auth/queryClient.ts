import { QueryClient } from "@tanstack/react-query";

// Shared inside apps/admin so expiry, logout, and account switches clear every admin query and mutation.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Never pause admin writes offline to resume under a different account later.
      // gcTime: 0 evicts unobserved mutations immediately; active sensitive mutations are
      // explicitly reset after settling, and clearAdminQueries() clears MutationCache on
      // every identity transition.
      networkMode: "always",
      gcTime: 0,
      retry: false,
    },
  },
});
