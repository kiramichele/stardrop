import { requireUser } from "@/lib/auth";
import { getProgramsForUser } from "@/lib/playground-server";
import { getUnitySimulationEnabled } from "@/lib/app-settings-server";
import { PageHeader } from "@/components/ui/PageHeader";
import { PlaygroundClient } from "@/components/playground/PlaygroundClient";
import { getCourseScope } from "@/lib/courses-server";

export default async function PlaygroundPage() {
  const user = await requireUser();
  const [programs, unityEnabled, { course }] = await Promise.all([
    getProgramsForUser(user.id),
    getUnitySimulationEnabled(),
    getCourseScope(),
  ]);
  // C# + Unity only where the course has the Unity tools (Game Design);
  // CS Principles is Python only.
  const allowCSharp = !!course?.tools.includes("unity_lab");

  return (
    <>
      <PageHeader
        eyebrow="Sandbox"
        title="Playground"
        description={
          allowCSharp
            ? "Write code, run it, or have Claude tell you what it would do in Unity. Save anything worth keeping."
            : "Write Python and run it right here, including turtle drawings and pygame games. Save anything worth keeping."
        }
      />
      <PlaygroundClient
        savedPrograms={programs}
        initialProgram={null}
        currentUserId={user.id}
        unitySimulationEnabled={unityEnabled}
        allowCSharp={allowCSharp}
        defaultLanguage={allowCSharp ? "csharp" : "python"}
      />
    </>
  );
}
