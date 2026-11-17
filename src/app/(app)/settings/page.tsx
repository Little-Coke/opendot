import { ChannelDevices } from "@/components/channel-devices";
import { PageBody } from "@/components/shell";
import { ModelSettingsForm } from "@/components/model-settings";
import { PreferencesForm } from "@/components/preferences-form";
import { RoutineEntry } from "@/components/routine-entry";
import { WorkspaceMemory } from "@/components/workspace-memory";

export default function SettingsPage() {
  return (
    <PageBody title="设置">
      <PreferencesForm />
      <ModelSettingsForm />
      <WorkspaceMemory />
      <ChannelDevices />
      <RoutineEntry />
    </PageBody>
  );
}
