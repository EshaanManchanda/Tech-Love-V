"use client";

import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "./api";

export interface CurrentUser {
  _id: string;
  name: string;
  email: string;
  role: "customer" | "admin";
}

export function useUser() {
  return useQuery<CurrentUser | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<CurrentUser | null>("/api/auth/session");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        // ponytail: an API deployed before /session existed answers 404; ask /me instead. Drop once the API is redeployed.
        if (err instanceof ApiError && err.status === 404) return api<CurrentUser>("/api/auth/me").catch(() => null);
        throw err;
      }
    },
  });
}
