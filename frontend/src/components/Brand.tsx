"use client";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
export default function Brand(){
  const { state } = useAuth();
  const signedIn = state.status === "authenticated";
  return <Link href={signedIn ? "/dashboard" : "/"} className="brand" aria-label={signedIn ? "CAFlow overview" : "CAFlow home"}><span className="brand-mark" aria-hidden="true"><i/><i/><i/></span>CAFlow</Link>;
}
