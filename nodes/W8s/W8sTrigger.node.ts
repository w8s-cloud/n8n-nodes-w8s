import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { TERMINAL, runUrl, seg, w8sApiRequest } from './transport';

/** How many finished run IDs are remembered between polls. */
const SEEN_MAX = 500;

/**
 * Fires when a run in a cluster finishes: polls the cluster's latest runs
 * and emits each run that has reached one of the chosen statuses since the
 * last poll. The first poll only remembers what has already finished, so
 * activating a workflow does not replay a cluster's history.
 */
export class W8sTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'w8s Trigger',
		name: 'w8sTrigger',
		icon: 'file:w8s.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{"Runs in " + $parameter["cluster"]}}',
		description: 'Starts the workflow when a w8s pipeline run finishes',
		defaults: { name: 'w8s Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'w8sOAuth2Api', required: true }],
		properties: [
			{
				displayName: 'Cluster Name or ID',
				name: 'cluster',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getClusters' },
				required: true,
				default: '',
				description:
					'Whose runs to watch. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Statuses',
				name: 'statuses',
				type: 'multiOptions',
				options: [
					{ name: 'Cancelled', value: 'Cancelled' },
					{ name: 'Failed', value: 'Failed' },
					{ name: 'Succeeded', value: 'Succeeded' },
				],
				default: ['Failed'],
				description: 'Fire for runs that end with one of these',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				options: [
					{
						displayName: 'Repository',
						name: 'repository',
						type: 'string',
						default: '',
						placeholder: 'owner/repo',
						description: 'Only runs of this repository',
					},
					{
						displayName: 'Pipeline',
						name: 'pipeline',
						type: 'string',
						default: '',
						placeholder: '/ops/release/release',
						description: 'Only runs of this pipeline ID',
					},
					{
						displayName: 'Branch',
						name: 'branch',
						type: 'string',
						default: '',
						placeholder: 'main',
						description: 'Only runs of this branch or tag',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getClusters(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const clusters = (await w8sApiRequest.call(this, 'GET', '/clusters')) as IDataObject[];
				return clusters
					.map((c) => String(c.cluster_id))
					.sort()
					.map((id) => ({ name: id, value: id }));
			},
		},
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const cluster = this.getNodeParameter('cluster') as string;
		const statuses = this.getNodeParameter('statuses', []) as string[];
		const filters = this.getNodeParameter('filters', {}) as IDataObject;

		const runs = (await w8sApiRequest.call(
			this,
			'GET',
			`/clusters/${seg(cluster)}/ci/runs`,
			undefined,
			{ limit: 100 },
		)) as IDataObject[];

		const matches = (run: IDataObject) =>
			statuses.includes(String(run.status)) &&
			(!filters.repository || run.repo_full_name === filters.repository) &&
			(!filters.pipeline || run.pipeline === filters.pipeline) &&
			(!filters.branch || run.git_ref === filters.branch);

		const finished = runs.filter((r) => TERMINAL.includes(String(r.status)));

		// A manual test run shows the newest match, without touching what
		// the active workflow has seen.
		if (this.getMode() === 'manual') {
			const newest = finished.find(matches);
			if (!newest) return null;
			newest.url = await runUrl.call(this, String(newest.id));
			return [[{ json: newest }]];
		}

		const state = this.getWorkflowStaticData('node');
		const firstPoll = !Array.isArray(state.seen);
		const seen = new Set<string>(firstPoll ? [] : (state.seen as string[]));

		const fresh = finished.filter((r) => !seen.has(String(r.id)));
		for (const r of fresh) seen.add(String(r.id));
		// Newest first from the hub: keep the most recent IDs.
		state.seen = [...finished.map((r) => String(r.id)), ...seen].filter(
			(id, idx, all) => all.indexOf(id) === idx,
		).slice(0, SEEN_MAX);

		if (firstPoll) return null;
		const emit = fresh.filter(matches).reverse();
		if (!emit.length) return null;
		const items: INodeExecutionData[] = [];
		for (const run of emit) {
			run.url = await runUrl.call(this, String(run.id));
			items.push({ json: run });
		}
		return [items];
	}
}
