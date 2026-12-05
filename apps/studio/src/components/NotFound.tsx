import { Link } from "@tanstack/solid-router";

export function NotFound() {
  return (
    <div class="mx-auto flex max-w-md flex-col items-center gap-3 p-12 text-center">
      <h1 class="text-lg font-semibold">Page not found</h1>
      <p class="text-sm text-muted">The page you are looking for does not exist.</p>
      <Link to="/projects" class="text-sm text-brand underline">
        Back to projects
      </Link>
    </div>
  );
}
