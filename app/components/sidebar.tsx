import { NavLink, Form, useLocation } from "react-router";
import { useState, useEffect, useRef } from "react";
import { cn } from "~/lib/utils";
import { UserRole } from "~/db/schema";
import { UserAvatar } from "~/components/user-avatar";
import {
  BookOpen,
  ChartColumn,
  LayoutDashboard,
  GraduationCap,
  MessageSquare,
  Shield,
  Tag,
  Users,
  UsersRound,
  Moon,
  Sun,
  LogOut,
  Settings,
  Menu,
  X,
} from "lucide-react";

interface CurrentUser {
  id: number;
  name: string;
  role: UserRole;
  avatarUrl: string | null;
}

interface RecentCourse {
  courseId: number;
  title: string;
  slug: string;
  coverImageUrl: string | null;
  completedLessons: number;
  totalLessons: number;
  progress: number;
}

interface SidebarProps {
  currentUser: CurrentUser | null;
  recentCourses?: RecentCourse[];
  isTeamAdmin?: boolean;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  roles: UserRole[] | "all";
}

const navItems: NavItem[] = [
  {
    label: "Browse Courses",
    to: "/courses",
    icon: <BookOpen className="size-4" />,
    roles: "all",
  },
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: <LayoutDashboard className="size-4" />,
    roles: [UserRole.Student],
  },
  {
    label: "My Courses",
    to: "/instructor",
    icon: <GraduationCap className="size-4" />,
    roles: [UserRole.Instructor],
  },
  {
    label: "Analytics",
    to: "/instructor/analytics",
    icon: <ChartColumn className="size-4" />,
    roles: [UserRole.Instructor, UserRole.Admin],
  },
  {
    label: "Questions",
    to: "/instructor/questions",
    icon: <MessageSquare className="size-4" />,
    roles: [UserRole.Instructor, UserRole.Admin],
  },
  {
    label: "Manage Users",
    to: "/admin/users",
    icon: <Users className="size-4" />,
    roles: [UserRole.Admin],
  },
  {
    label: "Manage Courses",
    to: "/admin/courses",
    icon: <Shield className="size-4" />,
    roles: [UserRole.Admin],
  },
  {
    label: "Categories",
    to: "/admin/categories",
    icon: <Tag className="size-4" />,
    roles: [UserRole.Admin],
  },
];

function isVisible(item: NavItem, role: UserRole | null): boolean {
  if (item.roles === "all") return true;
  if (!role) return false;
  return item.roles.includes(role);
}

export function Sidebar({
  currentUser,
  recentCourses = [],
  isTeamAdmin = false,
}: SidebarProps) {
  const currentUserRole = currentUser?.role ?? null;
  const [isDark, setIsDark] = useState(false);
  // Narrow screens only: the sidebar is a slide-over opened from a top bar.
  const [isOpen, setIsOpen] = useState(false);
  // key, not pathname: tapping the current page's link must close it too.
  const { key } = useLocation();
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setIsOpen(false);
  }, [key]);

  useEffect(() => {
    if (!isOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);

    // Keep focus in the menu while it covers the page, then hand it back.
    const page = document.querySelector("main");
    const opener = openButton.current;
    page?.setAttribute("inert", "");
    closeButton.current?.focus();
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      page?.removeAttribute("inert");
      opener?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleDarkMode() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("cadence-theme", next ? "dark" : "light");
    } catch {}
  }

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-sidebar-border bg-sidebar px-4 text-sidebar-foreground md:hidden">
        <button
          ref={openButton}
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open menu"
          aria-expanded={isOpen}
          className="rounded-md p-1 hover:bg-sidebar-accent"
        >
          <Menu className="size-5" />
        </button>
        <NavLink to="/" className="text-lg font-bold tracking-tight">
          Cadence
        </NavLink>
      </header>

      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-[60] flex w-56 shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:visible md:static md:z-auto md:translate-x-0",
          // invisible also takes the closed menu out of the tab order.
          isOpen ? "visible translate-x-0" : "invisible -translate-x-full"
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-4">
          <NavLink to="/" className="text-lg font-bold tracking-tight">
            Cadence
          </NavLink>
          <button
            ref={closeButton}
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close menu"
            className="rounded-md p-1 hover:bg-sidebar-accent md:hidden"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems
            .filter((item) => isVisible(item, currentUserRole))
            .map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  )
                }
              >
                {item.icon}
                {item.label}
              </NavLink>
            ))}
          {isTeamAdmin && (
            <NavLink
              to="/team"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )
              }
            >
              <UsersRound className="size-4" />
              Team
            </NavLink>
          )}
        </nav>

        {recentCourses.length > 0 && (
          <div className="border-t border-sidebar-border p-3">
            <div className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/50">
              Recent Courses
            </div>
            <div className="space-y-1">
              {recentCourses.map((course) => (
                <NavLink
                  key={course.courseId}
                  to={`/courses/${course.slug}`}
                  className={({ isActive }) =>
                    cn(
                      "block rounded-md px-3 py-2 transition-colors",
                      isActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    )
                  }
                >
                  <div className="truncate text-sm font-medium">
                    {course.title}
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-sidebar-accent">
                      <div
                        className="h-1.5 rounded-full bg-primary"
                        style={{ width: `${course.progress}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-xs text-sidebar-foreground/50">
                      {course.progress}%
                    </span>
                  </div>
                </NavLink>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-sidebar-border p-3 space-y-1">
          <button
            onClick={toggleDarkMode}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {isDark ? "Light Mode" : "Dark Mode"}
          </button>

          {currentUser && (
            <div className="flex items-center gap-3 rounded-md px-3 py-2">
              <UserAvatar
                name={currentUser.name}
                avatarUrl={currentUser.avatarUrl}
              />
              <div className="flex-1 min-w-0">
                <div className="truncate text-sm font-medium">
                  {currentUser.name}
                </div>
                <div className="truncate text-xs capitalize text-sidebar-foreground/50">
                  {currentUser.role}
                </div>
              </div>
              <NavLink
                to="/settings"
                title="Settings"
                className="rounded-md p-1 text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <Settings className="size-4" />
              </NavLink>
              <Form method="post" action="/api/logout">
                <button
                  type="submit"
                  title="Sign out"
                  className="rounded-md p-1 text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <LogOut className="size-4" />
                </button>
              </Form>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
