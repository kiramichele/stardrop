import Link from "next/link";
import { ArrowLeft, FileText, Download } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireFullTeacher } from "@/lib/auth";
import { getCourseScope } from "@/lib/courses-server";
import { NO_COURSE_ID } from "@/lib/courses";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import ImportForm from "./ImportForm";

export default async function ImportPage() {
  await requireFullTeacher();
  const supabase = await createClient();
  const { course } = await getCourseScope();

  const { data: classes } = await supabase
    .from("classes")
    .select("id, name, term")
    .eq("course_id", course?.id ?? NO_COURSE_ID)
    .order("name", { ascending: true });

  return (
    <>
      <Link
        href="/teacher/classes"
        className="inline-flex items-center gap-1.5 text-sm text-wood-600 hover:text-terracotta-700 transition-colors mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to classes
      </Link>

      <PageHeader
        eyebrow="Roster import"
        title="Import students from CSV"
        description={`Imports into ${course?.name ?? "the current course"}. Generate usernames and passwords in bulk. Re-running the same file is safe — duplicates are skipped. Students who already have an account (same email) are just added to the new class.`}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <ImportForm classes={classes ?? []} />
        </div>

        <Card>
          <div className="flex items-center gap-2 mb-3">
            <FileText className="w-4 h-4 text-wood-500" strokeWidth={1.75} />
            <h3 className="font-display text-lg text-wood-900">CSV format</h3>
          </div>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="label-eyebrow mb-1">Required columns</dt>
              <dd className="text-wood-700 font-mono text-xs leading-relaxed">
                first_name<br />
                last_name<br />
                real_email
              </dd>
            </div>
            <div>
              <dt className="label-eyebrow mb-1">Optional columns</dt>
              <dd className="text-wood-700 font-mono text-xs leading-relaxed">
                student_id<br />
                section
              </dd>
            </div>
            <div>
              <dt className="label-eyebrow mb-1">How sections work</dt>
              <dd className="text-wood-600 text-xs leading-relaxed">
                Include a <code className="text-terracotta-700 font-mono">section</code> column
                to import multiple classes at once. Or skip it and pick one
                existing class to import into.
              </dd>
            </div>
            <div>
              <dt className="label-eyebrow mb-1">Canvas exports work too</dt>
              <dd className="text-wood-600 text-xs leading-relaxed">
                Upload a Canvas gradebook export (Grades → Export) as is.
                Names, school emails and SIS IDs are read from it. Each
                student&apos;s section becomes its period name (like
                &quot;Period 4th Block&quot;), unless you pick a class above.
              </dd>
            </div>
          </dl>
          <a
            href="/roster-template.csv"
            download
            className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-terracotta-700 hover:text-terracotta-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Download template
          </a>
        </Card>
      </div>
    </>
  );
}