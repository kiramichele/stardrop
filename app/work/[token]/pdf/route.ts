import { getWorkSampleByToken } from "@/lib/work-samples-server";
import { renderWorkSamplePdf } from "@/lib/work-sample-pdf";
import { studentFullName } from "@/lib/work-samples";

// "Download work sample" — the PDF of a turned-in assignment. Public like
// the /work/[token] page it belongs to (the token is the access).

export const dynamic = "force-dynamic";

function fileSafe(text: string): string {
  return (
    text
      .replace(/[^A-Za-z0-9 _-]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "work"
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const sample = await getWorkSampleByToken(token);
  if (!sample) return new Response("Not found", { status: 404 });

  const origin = new URL(request.url).origin;
  const pdf = await renderWorkSamplePdf(sample, origin);
  const s = sample.snapshot;
  const filename = `${fileSafe(studentFullName(s.student))}_${fileSafe(s.assignment.title)}.pdf`;

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
