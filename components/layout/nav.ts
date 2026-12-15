import {
  LayoutDashboard,
  Users,
  BookOpen,
  ClipboardList,
  ClipboardCheck,
  MessagesSquare,
  Calendar,
  Award,
  Trophy,
  GraduationCap,
  Presentation,
  UserRound,
  BarChart3,
  Sparkles,
  Terminal,
  Settings,
  Table2,
  BookMarked,
  Radio,
  Box,
  Layers,
  type LucideIcon,
} from "lucide-react";
import { toolForHref, type CourseToolKey } from "@/lib/courses";
import { GRADING_IN_STARDROP } from "@/lib/features";

/** Pages that only exist for grading (hidden while grading is in Canvas). */
const GRADING_HREFS = ["/teacher/grading", "/teacher/gradebook", "/student/grades"];

// Shared navigation config — used by both the desktop Sidebar and the
// mobile drawer so the two never drift apart.

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  comingSoon?: boolean;
};

export const teacherNav: NavItem[] = [
  { label: "Dashboard", href: "/teacher", icon: LayoutDashboard },
  { label: "Courses", href: "/teacher/courses", icon: Layers },
  { label: "Analytics", href: "/teacher/analytics", icon: BarChart3 },
  { label: "Classes", href: "/teacher/classes", icon: Users },
  { label: "Roster", href: "/teacher/students", icon: UserRound },

  { label: "Lessons", href: "/teacher/lessons", icon: BookOpen },
  { label: "Assignments", href: "/teacher/assignments", icon: ClipboardList },
  { label: "Grading", href: "/teacher/grading", icon: ClipboardCheck },
  { label: "Gradebook", href: "/teacher/gradebook", icon: Table2 },
  { label: "Voice chat", href: "/teacher/voice", icon: Radio },
  { label: "Slideshows", href: "/slideshows", icon: Presentation },
  { label: "Constellation", href: "/starhub", icon: Sparkles },
  { label: "Playground", href: "/playground", icon: Terminal },
  { label: "Unity Lab", href: "/unity-lab", icon: Box },
  { label: "Cheat sheet", href: "/cheatsheet", icon: BookMarked },
  { label: "Discussions", href: "/discussions", icon: MessagesSquare },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Exam Prep", href: "/exam-prep", icon: GraduationCap },
  { label: "Settings", href: "/teacher/settings", icon: Settings },
];

// Reduced-access staff (e.g. an assistant principal): browse content and
// manage class rosters / reset passwords, but nothing that shows grades,
// analytics, or full student profiles.
export const limitedStaffNav: NavItem[] = [
  { label: "Classes", href: "/teacher/classes", icon: Users },
  { label: "Assignments", href: "/teacher/assignments", icon: ClipboardList },
  { label: "Lessons", href: "/teacher/lessons", icon: BookOpen },
  { label: "Slideshows", href: "/slideshows", icon: Presentation },
  { label: "Calendar", href: "/calendar", icon: Calendar },
];

export const studentNav: NavItem[] = [
  { label: "Dashboard", href: "/student", icon: LayoutDashboard },
  { label: "Lessons", href: "/student/lessons", icon: BookOpen },
  { label: "Assignments", href: "/student/assignments", icon: ClipboardList },
  { label: "Grades", href: "/student/grades", icon: Award },
  { label: "Achievements", href: "/student/achievements", icon: Trophy },
  { label: "Slideshows", href: "/slideshows", icon: Presentation },
  { label: "Constellation", href: "/starhub", icon: Sparkles },
  { label: "Playground", href: "/playground", icon: Terminal },
  { label: "Unity Lab", href: "/unity-lab", icon: Box },
  { label: "Cheat sheet", href: "/cheatsheet", icon: BookMarked },
  { label: "Discussions", href: "/discussions", icon: MessagesSquare },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Exam Prep", href: "/exam-prep", icon: GraduationCap },
];

/**
 * Drop the optional tools the current course has switched off (see
 * COURSE_TOOLS in lib/courses.ts). Core pages always stay.
 */
export function navForCourse(
  items: NavItem[],
  tools: readonly CourseToolKey[]
): NavItem[] {
  return items.filter((item) => {
    if (!GRADING_IN_STARDROP && GRADING_HREFS.includes(item.href)) return false;
    const tool = toolForHref(item.href);
    return tool === null || tools.includes(tool);
  });
}
