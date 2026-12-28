import { integrationPluginRegistry } from '@emdash/plugins/integrations';
import { issuesPluginRegistry } from '@emdash/plugins/issues';
import { integrationRequiresAccount } from '@core/features/issues/api/node/plugin-issue-adapter';
import type { IssueProviderCapabilities } from '@core/primitives/issue-providers/api';
import type { IntegrationProviderDescriptor } from '../api/contract';

function issueCapabilities(integrationId: string): IssueProviderCapabilities {
  const plugin = issuesPluginRegistry.get(integrationId);
  const requiredInputs = plugin?.capabilities.issues.requiredInputs ?? [];
  const issueFilter = plugin?.capabilities.issues.issueFilter;
  return {
    requiresRepositoryUrl: requiredInputs.includes('repositoryUrl'),
    requiresProjectFiles: requiredInputs.includes('projectFiles'),
    requiresAccount: integrationRequiresAccount(integrationId),
    supportsIssueContext: !!plugin?.behavior.issues?.getIssue,
    ...(issueFilter ? { issueFilter } : {}),
  };
}

function features(integrationId: string): string[] {
  const tags = issuesPluginRegistry.get(integrationId) ? ['issues'] : [];
  // GitHub's PR/repository support has no plugin type yet; keep the tags as a
  // documented exception until those capabilities exist.
  if (integrationId === 'github') tags.push('pullRequests', 'repositories');
  return tags;
}

export function buildIntegrationProviderDescriptors(): IntegrationProviderDescriptor[] {
  return integrationPluginRegistry.getAll().map((plugin) => ({
    id: plugin.metadata.id,
    name: plugin.metadata.name,
    description: plugin.metadata.description,
    features: features(plugin.metadata.id),
    issueCapabilities: issueCapabilities(plugin.metadata.id),
    auth: plugin.capabilities.auth,
    icon: plugin.assets.icon,
  }));
}
