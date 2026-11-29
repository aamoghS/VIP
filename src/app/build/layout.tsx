import type { Metadata } from "next";
import TrpcProvider from "@/components/TrpcProvider";

export const metadata: Metadata = {
  title: "Build",
};

export default function BuildLayout({ children }: { children: React.ReactNode }) {
  return <TrpcProvider>{children}</TrpcProvider>;
}
