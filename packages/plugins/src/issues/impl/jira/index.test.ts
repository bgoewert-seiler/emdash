import type { Logger } from '@emdash/shared/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectedIntegrationHostContext } from '../../../integrations/host';
import * as jiraClient from '../../../integrations/impl/jira/client';
import type { JiraClient } from '../../../integrations/impl/jira/types';
import { provider } from './index';

vi.mock('../../../integrations/impl/jira/client', async (importOriginal) => {
  const actual = await importOriginal<typeof jiraClient>();
  return {
    ...actual,
    createJiraClient: vi.fn(),
  };
});

const mockCreateJiraClient = vi.mocked(jiraClient.createJiraClient);
const mockSearchForIssues = vi.fn();

const issues = provider.behavior.issues;
if (!issues) {
  throw new Error('Jira issues behavior is not registered.');
}

function makeHost(): ConnectedIntegrationHostContext {
  const log: Logger = {
    level: 'info',
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    child: () => log,
  };
  return {
    log,
    credentials: {
      siteUrl: 'https://example.atlassian.net',
      email: 'user@example.com',
      apiToken: 'token',
    },
  };
}

function makeClient(): JiraClient {
  return {
    issueSearch: {
      searchForIssuesUsingJqlEnhancedSearchPost: mockSearchForIssues,
    },
  } as unknown as JiraClient;
}

function jiraIssue(key: string, summary = `${key} summary`) {
  return {
    id: key,
    key,
    fields: {
      summary,
      description: null,
      updated: '2026-05-30T12:00:00.000+0000',
      project: { key: key.split('-')[0], name: 'Project' },
      status: { name: 'To Do' },
      assignee: { displayName: 'Jona' },
    },
  };
}

function jiraError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function searchParams(callIndex: number) {
  return mockSearchForIssues.mock.calls[callIndex]?.[0] as Record<string, unknown>;
}

describe('jira issues plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateJiraClient.mockReturnValue(makeClient());
  });

  it('lists Jira issues through one enhanced search call', async () => {
    mockSearchForIssues.mockResolvedValueOnce({
      issues: [jiraIssue('ENG-1'), jiraIssue('ENG-2')],
    });

    const result = await issues.listIssues(makeHost(), { limit: 2 });

    expect(result).toEqual({
      success: true,
      data: [
        expect.objectContaining({ identifier: 'ENG-1' }),
        expect.objectContaining({ identifier: 'ENG-2' }),
      ],
    });
    expect(mockSearchForIssues).toHaveBeenCalledTimes(1);
    expect(searchParams(0)).toEqual({
      jql: '(updated >= -90d) AND (statusCategory != Done) ORDER BY updated DESC',
      maxResults: 2,
      fields: ['summary', 'description', 'updated', 'project', 'status', 'assignee'],
    });
  });

  it('searches Jira issues through one enhanced search call', async () => {
    mockSearchForIssues.mockResolvedValueOnce({
      issues: [jiraIssue('ENG-976')],
    });

    const result = await issues.searchIssues(makeHost(), {
      searchTerm: 'ENG-976',
      limit: 5,
    });

    expect(result).toEqual({
      success: true,
      data: [expect.objectContaining({ identifier: 'ENG-976' })],
    });
    expect(mockSearchForIssues).toHaveBeenCalledTimes(1);
    expect(searchParams(0)).toEqual({
      jql: '((key = "ENG-976" OR text ~ "ENG-976")) AND (statusCategory != Done) ORDER BY updated DESC',
      maxResults: 5,
      fields: ['summary', 'description', 'updated', 'project', 'status', 'assignee'],
    });
  });

  it('lists the issue whose key was searched ahead of issues that only mention it', async () => {
    mockSearchForIssues.mockResolvedValueOnce({
      issues: [jiraIssue('WEB-1000', 'Follow-up to WEB-994'), jiraIssue('WEB-994')],
    });

    const result = await issues.searchIssues(makeHost(), { searchTerm: 'web-994', limit: 5 });

    expect(result).toEqual({
      success: true,
      data: [
        expect.objectContaining({ identifier: 'WEB-994' }),
        expect.objectContaining({ identifier: 'WEB-1000' }),
      ],
    });
  });

  it('falls back to a text search when Jira rejects a key that does not exist', async () => {
    mockSearchForIssues
      .mockRejectedValueOnce(
        jiraError(400, "An issue with key 'WEB-99999' does not exist for field 'key'.")
      )
      .mockResolvedValueOnce({ issues: [jiraIssue('WEB-1000', 'Mentions WEB-99999')] });

    const result = await issues.searchIssues(makeHost(), { searchTerm: 'WEB-99999', limit: 5 });

    expect(result).toEqual({
      success: true,
      data: [expect.objectContaining({ identifier: 'WEB-1000' })],
    });
    expect(searchParams(1).jql).toBe(
      '(text ~ "WEB-99999") AND (statusCategory != Done) ORDER BY updated DESC'
    );
  });

  it('reports the error when the text search fallback for a key fails too', async () => {
    mockSearchForIssues
      .mockRejectedValueOnce(jiraError(400, 'bad key'))
      .mockRejectedValueOnce(jiraError(400, "Field 'nope' does not exist."));

    const result = await issues.searchIssues(makeHost(), { searchTerm: 'WEB-1', limit: 5 });

    expect(result).toEqual({
      success: false,
      error: { type: 'generic', message: "Field 'nope' does not exist." },
    });
  });

  it('does not retry a key search that failed for a reason other than a rejected query', async () => {
    mockSearchForIssues.mockRejectedValueOnce(jiraError(401, 'unauthorized'));

    const result = await issues.searchIssues(makeHost(), { searchTerm: 'WEB-1', limit: 5 });

    expect(result).toMatchObject({ success: false, error: { type: 'auth_failed' } });
    expect(mockSearchForIssues).toHaveBeenCalledTimes(1);
  });

  describe('a bare issue number', () => {
    function routeSearches(routes: {
      projects: string[];
      keys: Record<string, ReturnType<typeof jiraIssue>>;
      text?: ReturnType<typeof jiraIssue>[];
    }) {
      mockSearchForIssues.mockImplementation(async ({ jql }: { jql: string }) => {
        const key = /key = "([^"]+)"/.exec(jql)?.[1];
        if (key) {
          const issue = routes.keys[key];
          if (!issue) throw jiraError(400, `An issue with key '${key}' does not exist.`);
          return { issues: [issue] };
        }
        if (jql.includes('text ~')) return { issues: routes.text ?? [] };
        return { issues: routes.projects.map((project) => jiraIssue(`${project}-1`)) };
      });
    }

    it('finds the issue with that number in a project the scope covers', async () => {
      routeSearches({ projects: ['WEB'], keys: { 'WEB-123': jiraIssue('WEB-123') } });

      const result = await issues.searchIssues(makeHost(), { searchTerm: '123', limit: 5 });

      expect(result).toEqual({
        success: true,
        data: [expect.objectContaining({ identifier: 'WEB-123' })],
      });
    });

    it('lists the numbered issue ahead of issues that only mention the number', async () => {
      routeSearches({
        projects: ['WEB'],
        keys: { 'WEB-123': jiraIssue('WEB-123') },
        text: [jiraIssue('WEB-500', 'Order 123 failed'), jiraIssue('WEB-123')],
      });

      const result = await issues.searchIssues(makeHost(), { searchTerm: '123', limit: 5 });

      expect(result).toEqual({
        success: true,
        data: [
          expect.objectContaining({ identifier: 'WEB-123' }),
          expect.objectContaining({ identifier: 'WEB-500' }),
        ],
      });
    });

    it('returns the matching issue from each project that has one', async () => {
      routeSearches({
        projects: ['WEB', 'IT', 'OPS'],
        keys: { 'WEB-42': jiraIssue('WEB-42'), 'OPS-42': jiraIssue('OPS-42') },
      });

      const result = await issues.searchIssues(makeHost(), { searchTerm: '042', limit: 5 });

      expect(result).toEqual({
        success: true,
        data: [
          expect.objectContaining({ identifier: 'WEB-42' }),
          expect.objectContaining({ identifier: 'OPS-42' }),
        ],
      });
    });

    it('still finds text matches when no project has an issue with that number', async () => {
      routeSearches({ projects: ['WEB'], keys: {}, text: [jiraIssue('WEB-7', 'Port 99999')] });

      const result = await issues.searchIssues(makeHost(), { searchTerm: '99999', limit: 5 });

      expect(result).toEqual({
        success: true,
        data: [expect.objectContaining({ identifier: 'WEB-7' })],
      });
    });

    it('looks for the number only in projects inside the account filter', async () => {
      routeSearches({ projects: ['WEB'], keys: { 'WEB-123': jiraIssue('WEB-123') } });

      const host = makeHost();
      host.credentials = { ...host.credentials, jqlFilter: 'project = WEB' };

      await issues.searchIssues(host, { searchTerm: '123', limit: 5 });

      const jqls = mockSearchForIssues.mock.calls.map(
        ([params]) => (params as { jql: string }).jql
      );
      expect(jqls.every((jql) => jql.startsWith('(project = WEB) AND '))).toBe(true);
    });

    it('reports an auth failure instead of an empty result', async () => {
      mockSearchForIssues.mockRejectedValue(jiraError(401, 'unauthorized'));

      const result = await issues.searchIssues(makeHost(), { searchTerm: '123', limit: 5 });

      expect(result).toMatchObject({ success: false, error: { type: 'auth_failed' } });
    });
  });

  it('searches plain text terms with escaped JQL text matching', async () => {
    mockSearchForIssues.mockResolvedValueOnce({
      issues: [],
    });

    const result = await issues.searchIssues(makeHost(), {
      searchTerm: 'deprecated "search" endpoint',
      limit: 5,
    });

    expect(result).toEqual({
      success: true,
      data: [],
    });
    expect(mockSearchForIssues).toHaveBeenCalledTimes(1);
    expect(searchParams(0)).toEqual({
      jql: '(text ~ "deprecated \\"search\\" endpoint") AND (statusCategory != Done) ORDER BY updated DESC',
      maxResults: 5,
      fields: ['summary', 'description', 'updated', 'project', 'status', 'assignee'],
    });
  });

  it('matches a half-typed last word as a prefix', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [jiraIssue('WEB-1087')] });

    const result = await issues.searchIssues(makeHost(), {
      searchTerm: ' drone produc ',
      limit: 5,
    });

    expect(result).toEqual({
      success: true,
      data: [expect.objectContaining({ identifier: 'WEB-1087' })],
    });
    expect(searchParams(0).jql).toBe(
      '(text ~ "drone produc*") AND (statusCategory != Done) ORDER BY updated DESC'
    );
  });

  it('leaves terms ending in punctuation unchanged', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [] });

    await issues.searchIssues(makeHost(), { searchTerm: 'product*', limit: 5 });

    expect(searchParams(0).jql).toBe(
      '(text ~ "product*") AND (statusCategory != Done) ORDER BY updated DESC'
    );
  });

  it('returns an empty list for empty search terms without creating a client', async () => {
    const result = await issues.searchIssues(makeHost(), {
      searchTerm: '   ',
      limit: 5,
    });

    expect(result).toEqual({
      success: true,
      data: [],
    });
    expect(mockCreateJiraClient).not.toHaveBeenCalled();
  });

  it('maps SDK errors through the generic integration error mapper', async () => {
    mockSearchForIssues.mockRejectedValueOnce(jiraError(401, 'unauthorized'));

    const result = await issues.listIssues(makeHost(), { limit: 10 });

    expect(result).toEqual({
      success: false,
      error: {
        type: 'auth_failed',
        message: 'Jira authentication failed. Check your credentials.',
      },
    });
  });

  it('scopes the list to the account filter instead of the recent-activity window', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [] });
    const host = makeHost();
    host.credentials = { ...host.credentials, jqlFilter: 'project = WEB' };

    await issues.listIssues(host, { limit: 10 });

    expect(searchParams(0)).toMatchObject({
      jql: '(project = WEB) AND (statusCategory != Done) ORDER BY updated DESC',
    });
  });

  it("adds the sub-tasks of an epic's children to an epic filter", async () => {
    mockSearchForIssues
      .mockResolvedValueOnce({ issues: [jiraIssue('WEB-995'), jiraIssue('WEB-996')] })
      .mockResolvedValueOnce({ issues: [] });

    await issues.listIssues(makeHost(), {
      limit: 10,
      issueFilter: '("Epic Link" = WEB-994 OR key = WEB-994)',
    });

    expect(searchParams(0)).toMatchObject({
      jql: '"Epic Link" = WEB-994 OR parent = WEB-994',
    });
    expect(searchParams(1)).toMatchObject({
      jql: '((("Epic Link" = WEB-994 OR parent = WEB-994 OR parent in (WEB-995, WEB-996)) OR key = WEB-994)) AND (statusCategory != Done) ORDER BY updated DESC',
    });
  });

  it('leaves an epic filter alone when the epic has no children', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [] }).mockResolvedValueOnce({ issues: [] });

    await issues.listIssues(makeHost(), { limit: 10, issueFilter: '"Epic Link" = WEB-994' });

    expect(searchParams(1)).toMatchObject({
      jql: '(("Epic Link" = WEB-994 OR parent = WEB-994)) AND (statusCategory != Done) ORDER BY updated DESC',
    });
  });

  it('ANDs the account filter with the search term', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [] });
    const host = makeHost();
    host.credentials = { ...host.credentials, jqlFilter: 'project = WEB OR project = IT' };

    await issues.searchIssues(host, { searchTerm: 'certificate', limit: 5 });

    expect(searchParams(0)).toMatchObject({
      jql: '(project = WEB OR project = IT) AND (text ~ "certificate*") AND (statusCategory != Done) ORDER BY updated DESC',
    });
  });

  it('narrows the account filter with the project filter', async () => {
    mockSearchForIssues.mockResolvedValueOnce({ issues: [] });
    const host = makeHost();
    host.credentials = { ...host.credentials, jqlFilter: 'project = WEB' };

    await issues.listIssues(host, { limit: 10, issueFilter: 'assignee = currentUser()' });

    expect(searchParams(0)).toMatchObject({
      jql: '(project = WEB) AND (assignee = currentUser()) AND (statusCategory != Done) ORDER BY updated DESC',
    });
  });

  it('leaves completed issues out of lists and searches, even under a status filter', async () => {
    const host = makeHost();
    host.credentials = { ...host.credentials, jqlFilter: 'status = Done' };

    await issues.listIssues(host, { limit: 5 });
    await issues.searchIssues(host, { searchTerm: 'certificate', limit: 5 });

    expect(searchParams(0).jql).toContain('(statusCategory != Done)');
    expect(searchParams(1).jql).toContain('(statusCategory != Done)');
  });

  it('rejects a project filter that brings its own ORDER BY without querying Jira', async () => {
    const result = await issues.searchIssues(makeHost(), {
      searchTerm: 'cert',
      limit: 5,
      issueFilter: 'project = WEB order by created',
    });

    expect(result).toMatchObject({ success: false, error: { type: 'invalid_input' } });
    expect(mockSearchForIssues).not.toHaveBeenCalled();
  });

  it('rejects a project filter that closes its own parenthesis early without querying Jira', async () => {
    const result = await issues.listIssues(makeHost(), {
      limit: 5,
      issueFilter: 'project = WEB) OR (project = IT',
    });

    expect(result).toMatchObject({ success: false, error: { type: 'invalid_input' } });
    expect(mockSearchForIssues).not.toHaveBeenCalled();
  });

  it('lists Data Center issues through the v2 search with plain-text descriptions', async () => {
    const mockV2Search = vi.fn().mockResolvedValueOnce({
      issues: [
        {
          ...jiraIssue('OPS-7', 'Renew certificate'),
          fields: {
            ...jiraIssue('OPS-7', 'Renew certificate').fields,
            description: 'h3. Steps\n* renew the cert',
          },
        },
      ],
    });
    mockCreateJiraClient.mockReturnValue({
      issueSearch: { searchForIssuesUsingJqlPost: mockV2Search },
    } as unknown as JiraClient);
    const host = makeHost();
    host.credentials = {
      authMethod: 'pat',
      siteUrl: 'https://jira.example.com',
      personalAccessToken: 'dc-token',
    };

    const result = await issues.listIssues(host, { limit: 10 });

    expect(result).toEqual({
      success: true,
      data: [
        expect.objectContaining({
          identifier: 'OPS-7',
          title: 'Renew certificate',
          url: 'https://jira.example.com/browse/OPS-7',
          description: 'h3. Steps\n* renew the cert',
        }),
      ],
    });
    expect(mockSearchForIssues).not.toHaveBeenCalled();
  });

  it('returns invalid input for incomplete stored bearer credentials before constructing a client', async () => {
    const host = makeHost();
    host.credentials = {
      authMethod: 'bearer',
      siteUrl: 'https://example.atlassian.net',
      accessToken: 'oauth-token',
    };
    await expect(issues.listIssues(host, { limit: 10 })).resolves.toMatchObject({
      success: false,
      error: { type: 'invalid_input' },
    });
    await expect(
      issues.searchIssues(host, { searchTerm: 'ENG-1', limit: 10 })
    ).resolves.toMatchObject({
      success: false,
      error: { type: 'invalid_input' },
    });
    expect(mockCreateJiraClient).not.toHaveBeenCalled();
  });
});
