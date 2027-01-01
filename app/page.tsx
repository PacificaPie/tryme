import { redirect } from "next/navigation";
import { redirectSource } from "../public/reach-contract.js";

export default async function Home({searchParams}: {searchParams: Promise<{utm_source?: string | string[]}>}) {
  const source = redirectSource((await searchParams)?.utm_source);
  redirect(source ? "/site.html?utm_source=" + source + "#/" : "/site.html#/");
}
