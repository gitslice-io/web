import { PageHeader } from "./DocParts";
import {
  AgentAutomationsSection,
  InspectAndRunSection,
  PipelinesSection,
  TryBeforeLandingSection
} from "./automations/AutomationsAdvancedSections";
import {
  AutomationsYamlSection,
  BashContainersSection,
  CheckActionsSection,
  HowAutomationsWorkSection
} from "./automations/AutomationsCoreSections";
import {
  CodeIntelligenceSection,
  OfficialTemplatesSection,
  ReusableTemplatesSection,
  WorkerScriptsSection
} from "./automations/AutomationsIntegrationsSections";

export function AutomationsDoc() {
  return (
    <div>
      <PageHeader
        description="Define CI checks in .gitslice/config.yaml and standalone workflows in .gitslice/workflows/<name>.yaml — browse them in the Account Workflows Hub, follow live /runs/<id> streams, and run on self-hosted runners, Cloudflare Containers, or Cloudflare Workers."
        section="automations"
        title="Automations & CI"
      />
      <HowAutomationsWorkSection />
      <AutomationsYamlSection />
      <BashContainersSection />
      <CheckActionsSection />
      <CodeIntelligenceSection />
      <WorkerScriptsSection />
      <ReusableTemplatesSection />
      <OfficialTemplatesSection />
      <PipelinesSection />
      <AgentAutomationsSection />
      <InspectAndRunSection />
      <TryBeforeLandingSection />
    </div>
  );
}
