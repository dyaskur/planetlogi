import { QueryClient } from "@tanstack/react-query";

// Shared inside apps/admin so expiry, logout, and account switches clear every admin query.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});
