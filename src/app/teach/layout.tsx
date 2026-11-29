import type { Metadata } from "next";
import TrpcProvider from "@/components/TrpcProvider";

export const metadata: Metadata = {
  title: "Teach",
};

export default function TeachLayout({ children }: { children: React.ReactNode }) {
  return <TrpcProvider>{children}</TrpcProvider>;
}
