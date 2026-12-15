import "server-only";
import {
  Document,
  Page,
  Text,
  View,
  Image,
  Link,
  Font,
  StyleSheet,
  renderToBuffer,
} from "@react-pdf/renderer";
import { ASSIGNMENT_TYPE_LABELS, type AssignmentType } from "@/lib/assignments";
import { workSections } from "@/lib/work-sample-sections";
import { formatFileSize } from "@/lib/code-files";
import {
  studentFullName,
  workSamplePath,
  type WorkSampleView,
} from "@/lib/work-samples";

// The "Download work sample" PDF for /work/[token]. Fonts are Noto Sans
// (text) and Noto Sans Mono (code: ← ≠ ≤ ≥ for pseudocode, and no
// ligatures, so >= stays >=), all
// OFL, served from public/fonts/pdf and fetched by URL so the files don't
// need to be bundled into the server function.

let fontsRegisteredFor: string | null = null;

function registerFonts(origin: string) {
  if (fontsRegisteredFor) return;
  fontsRegisteredFor = origin;
  const f = (name: string) => `${origin}/fonts/pdf/${name}`;
  Font.register({
    family: "Noto Sans",
    fonts: [
      { src: f("NotoSans-Regular.ttf") },
      { src: f("NotoSans-Bold.ttf"), fontWeight: "bold" },
      { src: f("NotoSans-Italic.ttf"), fontStyle: "italic" },
    ],
  });
  Font.register({ family: "Noto Sans Mono", src: f("NotoSansMono-Regular.ttf") });
  // Never split words (or code) with hyphens.
  Font.registerHyphenationCallback((word) => [word]);
}

const C = {
  ink: "#15243a",
  muted: "#4f6c8d",
  faint: "#9eb2cc",
  line: "#d9e3ef",
  panel: "#f5f9fd",
  accent: "#c2410c",
};

const st = StyleSheet.create({
  page: {
    fontFamily: "Noto Sans",
    fontSize: 10,
    color: C.ink,
    paddingTop: 40,
    paddingBottom: 52,
    paddingHorizontal: 44,
    lineHeight: 1.4,
  },
  eyebrow: {
    fontSize: 8,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: C.muted,
    fontWeight: "bold",
  },
  title: { fontSize: 20, fontWeight: "bold", marginTop: 6, lineHeight: 1.25 },
  meta: { fontSize: 10, color: C.muted, marginTop: 6 },
  rule: { borderBottomWidth: 1, borderBottomColor: C.line, marginVertical: 14 },
  h2: { fontSize: 11, fontWeight: "bold", marginBottom: 6, marginTop: 4 },
  body: { fontSize: 10 },
  codeBox: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 4,
    padding: 8,
    marginBottom: 10,
  },
  codeLabel: { fontSize: 8, color: C.muted, marginBottom: 4 },
  code: { fontFamily: "Noto Sans Mono", fontSize: 8.5, lineHeight: 1.45 },
  qa: { marginBottom: 8 },
  qaPrompt: { fontWeight: "bold" },
  img: { maxWidth: "100%", maxHeight: 300, objectFit: "contain", marginBottom: 8 },
  footerLeft: {
    position: "absolute",
    bottom: 22,
    left: 44,
    fontSize: 8,
    color: C.faint,
  },
  verdict: { color: C.muted, fontSize: 9 },
});

/** react-pdf drops leading spaces; non-breaking ones keep indentation. */
function keepIndent(code: string): string {
  return code
    .replace(/\t/g, "    ")
    .replace(/\s+$/, "")
    .split("\n")
    .map((line) => line.replace(/^ +/, (sp) => " ".repeat(sp.length)))
    .join("\n");
}

function WorkSampleDocument({
  sample,
  origin,
}: {
  sample: WorkSampleView;
  origin: string;
}) {
  const s = sample.snapshot;
  const sections = workSections(s);
  const name = studentFullName(s.student);
  const typeLabel =
    s.assignment.type === "code"
      ? "Code"
      : (ASSIGNMENT_TYPE_LABELS[s.assignment.type as AssignmentType] ??
        s.assignment.type);
  const turnedIn = new Date(sample.turnedInAt).toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
  const link = `${origin}${workSamplePath(sample.token)}`;
  const urlFor = (p: string) => sample.fileUrls[p] ?? "";

  return (
    <Document
      title={`${s.assignment.title} - ${name}`}
      author={name}
      subject="Work sample"
      creator="Stardrop"
    >
      <Page size="LETTER" style={st.page} wrap>
        <Text style={st.eyebrow}>
          Work sample · {typeLabel}
          {s.className ? ` · ${s.className}` : ""}
        </Text>
        <Text style={st.title}>{s.assignment.title}</Text>
        <Text style={st.meta}>
          {name}
          {s.groupMembers.length > 1
            ? ` (group: ${s.groupMembers.join(", ")})`
            : ""}
          {"  ·  "}Turned in {turnedIn}
        </Text>

        <View style={st.rule} />

        {s.assignment.instructions ? (
          <View>
            <Text style={st.h2}>Directions</Text>
            <Text style={st.body}>{s.assignment.instructions}</Text>
            <View style={st.rule} />
          </View>
        ) : null}

        <Text style={st.h2}>
          Student work{sections.builtWithBlocks ? " (built with blocks)" : ""}
        </Text>

        {sections.code.map((c) => (
          <View key={c.label} style={st.codeBox}>
            <Text style={st.codeLabel}>{c.label}</Text>
            <Text style={st.code}>
              {c.code.trim() ? keepIndent(c.code) : "(empty)"}
            </Text>
          </View>
        ))}

        {sections.answers.map((qa, i) => (
          <View key={i} style={st.qa} wrap={false}>
            <Text style={st.qaPrompt}>
              {i + 1}. {qa.prompt}
            </Text>
            <Text>
              {qa.answer}
              {qa.correct === true ? (
                <Text style={st.verdict}>{"   (correct)"}</Text>
              ) : qa.correct === false ? (
                <Text style={st.verdict}>{"   (incorrect)"}</Text>
              ) : null}
            </Text>
          </View>
        ))}

        {sections.text ? <Text style={st.body}>{sections.text}</Text> : null}

        {s.media.length > 0 && (
          <View>
            <Text style={[st.h2, { marginTop: 10 }]}>
              Screenshots &amp; recordings
            </Text>
            {s.media.map((m, i) =>
              m.kind === "image" && urlFor(m.path) ? (
                // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt
                <Image key={i} src={urlFor(m.path)} style={st.img} />
              ) : (
                <Text key={i} style={st.body}>
                  Video recording: watch it at{" "}
                  <Link src={link}>{link}</Link>
                </Text>
              )
            )}
          </View>
        )}

        {s.files.length > 0 && (
          <View>
            <Text style={[st.h2, { marginTop: 10 }]}>Files the student added</Text>
            {s.files.map((f) => (
              <Text key={f.path} style={st.body}>
                • {f.name} ({formatFileSize(f.size)})
              </Text>
            ))}
          </View>
        )}

        {sections.code.length === 0 &&
          !sections.text &&
          sections.answers.length === 0 &&
          s.media.length === 0 && (
            <Text style={[st.body, { fontStyle: "italic", color: C.muted }]}>
              Nothing was written for this assignment.
            </Text>
          )}

        <Text style={st.footerLeft} fixed>
          {name} · {s.assignment.title}
        </Text>
      </Page>
    </Document>
  );
}

export async function renderWorkSamplePdf(
  sample: WorkSampleView,
  origin: string
): Promise<Buffer> {
  registerFonts(origin);
  return renderToBuffer(
    <WorkSampleDocument sample={sample} origin={origin} />
  );
}
