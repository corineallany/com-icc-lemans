import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/post-service")({ beforeLoad: () => { throw redirect({ to: "/planning" }); } });
