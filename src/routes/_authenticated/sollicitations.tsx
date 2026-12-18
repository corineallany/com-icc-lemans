import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/sollicitations")({
  component: () => <Navigate to="/planning" />,
});
