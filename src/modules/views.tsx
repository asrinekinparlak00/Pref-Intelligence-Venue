"use client";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { Loading } from "@/components/ui";

export const VIEWS: Record<string, ComponentType> = {
  overview: dynamic(() => import("./overview/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  universe: dynamic(() => import("./universe/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  indices: dynamic(() => import("./indices/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  "yield-monitor": dynamic(() => import("./yield-monitor/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  "relative-value": dynamic(() => import("./relative-value/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  "capital-structure": dynamic(() => import("./capital-structure/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  "cef-coverage": dynamic(() => import("./cef-coverage/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  auctions: dynamic(() => import("./auctions/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
  microstructure: dynamic(() => import("./microstructure/View"), { loading: () => <Loading label="Loading module" />, ssr: false }),
};
