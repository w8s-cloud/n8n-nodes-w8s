import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError, sleep } from 'n8n-workflow';

import { isTerminal, runUrl, seg, splitRepo, w8sApiRequest } from './transport';

/**
 * w8s pipelines from n8n: start a run of a repository's pipeline in one of
 * the organisation's clusters, read runs, cancel and rerun them.
 *
 * Programmatic rather than declarative because starting a run is several
 * dependent calls: the hub's scan of the repository at the branch (its
 * head commit and pipelines), the repository's build cluster, and then the
 * run itself - the same request the web app's Run button sends.
 */
export class W8s implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'w8s',
		name: 'w8s',
		icon: 'file:w8s.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Start and follow w8s pipeline runs',
		defaults: { name: 'w8s' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'w8sOAuth2Api', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Pipeline Run', value: 'run' },
					{ name: 'Cluster', value: 'cluster' },
				],
				default: 'run',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['run'] } },
				options: [
					{
						name: 'Cancel',
						value: 'cancel',
						description: 'Stop a run that is still going',
						action: 'Cancel a pipeline run',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get a run by ID',
						action: 'Get a pipeline run',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: "Get a cluster's latest runs, newest first",
						action: 'Get many pipeline runs',
					},
					{
						name: 'Rerun',
						value: 'rerun',
						description: 'Start a run again, of the same commit and parameters',
						action: 'Rerun a pipeline run',
					},
					{
						name: 'Start',
						value: 'start',
						description: "Start a run of a repository's pipeline",
						action: 'Start a pipeline run',
					},
				],
				default: 'start',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['cluster'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: "List the organisation's clusters",
						action: 'Get many clusters',
					},
				],
				default: 'getAll',
			},

			// Start
			{
				displayName: 'Repository Name or ID',
				name: 'repository',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getRepositories' },
				required: true,
				default: '',
				description:
					'A repository connected to your organisation, as owner/repo. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: { resource: ['run'], operation: ['start'] } },
			},
			{
				displayName: 'Branch',
				name: 'branch',
				type: 'string',
				default: '',
				placeholder: 'main',
				description: "Branch or tag to run. Empty means the repository's default branch.",
				displayOptions: { show: { resource: ['run'], operation: ['start'] } },
			},
			{
				displayName: 'Pipeline Name or ID',
				name: 'pipeline',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getPipelines',
					loadOptionsDependsOn: ['repository', 'branch'],
				},
				required: true,
				default: '',
				description:
					'The pipeline to run, by ID: /pipeline for the repository root\'s .w8s/pipeline/, /&lt;dir&gt;/&lt;name&gt; below it. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: { resource: ['run'], operation: ['start'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['run'], operation: ['start'] } },
				options: [
					{
						displayName: 'Cluster Name or ID',
						name: 'cluster',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getClusters' },
						default: '',
						description:
							"Where to run. Empty means the repository's build cluster, else the environment's cluster. Choose from the list, or specify an ID using an <a href=\"https://docs.n8n.io/code/expressions/\">expression</a>.",
					},
					{
						displayName: 'Commit SHA',
						name: 'commitSha',
						type: 'string',
						default: '',
						description: "The commit to run. Empty means the branch's head.",
					},
					{
						displayName: 'Environment Name or ID',
						name: 'environment',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getEnvironments' },
						default: '',
						description:
							'The environment to run in. Empty means the organisation\'s default. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Parameters',
						name: 'params',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						default: {},
						description:
							"Values for the parameters the pipeline declares (# param:). What is not given takes its default.",
						options: [
							{
								displayName: 'Parameter',
								name: 'param',
								values: [
									{ displayName: 'Name', name: 'name', type: 'string', default: '' },
									{ displayName: 'Value', name: 'value', type: 'string', default: '' },
								],
							},
						],
					},
				],
			},

			// Get, Cancel, Rerun
			{
				displayName: 'Run ID',
				name: 'runId',
				type: 'string',
				required: true,
				default: '',
				description: 'The run\'s ID, or its URL (…/cicd/runs/&lt;id&gt;)',
				displayOptions: {
					show: { resource: ['run'], operation: ['get', 'cancel', 'rerun'] },
				},
			},

			// Start, Rerun
			{
				displayName: 'Wait for Completion',
				name: 'wait',
				type: 'boolean',
				default: false,
				description:
					'Whether to wait until the run has finished, and output it then. Off, the node outputs the run as it was started.',
				displayOptions: { show: { resource: ['run'], operation: ['start', 'rerun'] } },
			},
			{
				displayName: 'Timeout (Minutes)',
				name: 'timeoutMinutes',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 60,
				description: 'How long to wait before failing the node. The run itself is not stopped.',
				displayOptions: {
					show: { resource: ['run'], operation: ['start', 'rerun'], wait: [true] },
				},
			},
			{
				displayName: 'Fail If the Run Fails',
				name: 'failOnFailure',
				type: 'boolean',
				default: true,
				description: 'Whether a run that ends Failed or Cancelled fails this node',
				displayOptions: {
					show: { resource: ['run'], operation: ['start', 'rerun'], wait: [true] },
				},
			},

			// Get Many
			{
				displayName: 'Cluster Name or ID',
				name: 'cluster',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getClusters' },
				required: true,
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: { show: { resource: ['run'], operation: ['getAll'] } },
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 200 },
				default: 50,
				description: 'Max number of results to return',
				displayOptions: { show: { resource: ['run'], operation: ['getAll'] } },
			},
		],
	};

	methods = {
		loadOptions: {
			async getRepositories(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const repos = (await w8sApiRequest.call(this, 'GET', '/github/repos')) as IDataObject[];
				return repos
					.map((r) => String(r.repo_full_name))
					.sort()
					.map((name) => ({ name, value: name }));
			},

			async getPipelines(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const repository = this.getCurrentNodeParameter('repository') as string;
				if (!repository) return [];
				const branch = (this.getCurrentNodeParameter('branch') as string) ?? '';
				const scan = await scanRepository.call(this, repository, branch);
				return (scan.artifacts as IDataObject[]).map((a) => {
					const id = pipelineId(a);
					const path = String(a.path ?? '');
					return {
						name: id,
						value: id,
						description: a.problem
							? `Cannot run: ${String(a.problem)}`
							: path
								? `in ${path}/`
								: 'at the repository root',
					};
				});
			},

			async getClusters(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const clusters = (await w8sApiRequest.call(this, 'GET', '/clusters')) as IDataObject[];
				return clusters
					.map((c) => String(c.cluster_id))
					.sort()
					.map((id) => ({ name: id, value: id }));
			},

			async getEnvironments(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const envs = (await w8sApiRequest.call(this, 'GET', '/environments')) as IDataObject[];
				return envs.map((e) => ({
					name: e.is_default ? `${String(e.name)} (default)` : String(e.name),
					value: String(e.id),
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let result: IDataObject | IDataObject[];

				if (resource === 'cluster') {
					result = (await w8sApiRequest.call(this, 'GET', '/clusters')) as IDataObject[];
				} else if (operation === 'start') {
					result = await startRun.call(this, i);
					result = await maybeWait.call(this, i, result);
				} else if (operation === 'get') {
					result = await getRun.call(this, runIdParam.call(this, i));
				} else if (operation === 'getAll') {
					const cluster = this.getNodeParameter('cluster', i) as string;
					const limit = this.getNodeParameter('limit', i) as number;
					result = (await w8sApiRequest.call(
						this,
						'GET',
						`/clusters/${seg(cluster)}/ci/runs`,
						undefined,
						{ limit },
					)) as IDataObject[];
				} else if (operation === 'cancel' || operation === 'rerun') {
					const run = await getRun.call(this, runIdParam.call(this, i));
					result = (await w8sApiRequest.call(
						this,
						'POST',
						`/clusters/${seg(String(run.cluster_id))}/ci/runs/${seg(String(run.id))}/${operation}`,
					)) as IDataObject;
					if (operation === 'rerun') {
						result = await maybeWait.call(this, i, result);
					}
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown operation ${operation}`, {
						itemIndex: i,
					});
				}

				const rows = Array.isArray(result) ? result : [result];
				for (const row of rows) {
					if (row.id && row.status) row.url = await runUrl.call(this, String(row.id));
					out.push({ json: row, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeOperationError || error instanceof NodeApiError) throw error;
				if ((error as IDataObject).httpCode || (error as IDataObject).response) {
					throw new NodeApiError(this.getNode(), error as any, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [out];
	}
}

/** The hub's scan of a repository at a branch: its head commit and pipelines. */
async function scanRepository(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	repository: string,
	branch: string,
): Promise<IDataObject> {
	const [owner, repo] = splitRepo(repository);
	const qs: IDataObject = {};
	if (branch.trim()) qs.ref = branch.trim();
	return (await w8sApiRequest.call(
		this,
		'GET',
		`/github/repos/${seg(owner)}/${seg(repo)}/artifacts`,
		undefined,
		qs,
	)) as IDataObject;
}

/**
 * A pipeline's id: what the scan says, else its directory's shorthand
 * (`/pipeline` at the root, `/<dir>/<last segment>` below it) for a scan
 * cached before ids existed.
 */
function pipelineId(artifact: IDataObject): string {
	if (artifact.pipeline) return String(artifact.pipeline);
	return shorthandId(String(artifact.path ?? ''));
}

function shorthandId(path: string): string {
	if (!path) return '/pipeline';
	return `/${path}/${path.split('/').pop()}`;
}

/** The image a run is named after, as the web app sends it. */
function imageName(repository: string, artifact: IDataObject): string {
	const fed = (artifact.images as IDataObject[] | undefined)?.[0]?.name;
	if (fed) return String(fed);
	const path = String(artifact.path ?? '');
	return path ? (path.split('/').pop() as string) : repository.split('/')[1];
}

/** `abc` or `https://…/cicd/runs/abc/` → `abc`. */
function runIdParam(this: IExecuteFunctions, i: number): string {
	const raw = (this.getNodeParameter('runId', i) as string).trim().replace(/\/+$/, '');
	return raw.split('/').pop() as string;
}

async function getRun(this: IExecuteFunctions, id: string): Promise<IDataObject> {
	return (await w8sApiRequest.call(this, 'GET', `/ci-runs/${seg(id)}`)) as IDataObject;
}

/** Where a run goes when the node does not say: the repository's build
 * cluster, else the named or default environment's cluster. */
async function clusterFor(
	this: IExecuteFunctions,
	repository: string,
	environment: string,
): Promise<string> {
	const repos = (await w8sApiRequest.call(this, 'GET', '/github/repos')) as IDataObject[];
	const connected = repos.find((r) => r.repo_full_name === repository);
	const build = (connected?.artifact as IDataObject | undefined)?.build_cluster_id;
	if (build) return String(build);
	// No default environment answers 404: then there is no cluster to take.
	const env = (await w8sApiRequest
		.call(this, 'GET', `/environments/${seg(environment || 'default')}`)
		.catch(() => null)) as IDataObject | null;
	if (env?.cluster_id) return String(env.cluster_id);
	throw new NodeOperationError(
		this.getNode(),
		`${repository} has no build cluster and the environment has no cluster: set Cluster`,
	);
}

async function startRun(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const repository = (this.getNodeParameter('repository', i) as string).trim();
	const branch = this.getNodeParameter('branch', i, '') as string;
	const wanted = (this.getNodeParameter('pipeline', i) as string).trim();
	const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;

	const scan = await scanRepository.call(this, repository, branch);
	const artifacts = (scan.artifacts as IDataObject[]) ?? [];
	const artifact = artifacts.find((a) => pipelineId(a) === wanted);
	if (!artifact) {
		throw new NodeOperationError(
			this.getNode(),
			`${repository} has no pipeline ${wanted} at ${String(scan.reference)}; it has ${
				artifacts.map(pipelineId).join(', ') || 'none'
			}`,
			{ itemIndex: i },
		);
	}
	if (artifact.problem) {
		throw new NodeOperationError(
			this.getNode(),
			`${wanted} cannot run: ${String(artifact.problem)}`,
			{ itemIndex: i },
		);
	}

	const commitSha = String(extra.commitSha || scan.head_sha || '').trim();
	if (!commitSha) {
		throw new NodeOperationError(
			this.getNode(),
			`Could not resolve the head commit of ${String(scan.reference)}; set Commit SHA`,
			{ itemIndex: i },
		);
	}

	const environment = String(extra.environment ?? '');
	const cluster =
		String(extra.cluster ?? '') || (await clusterFor.call(this, repository, environment));

	const params: IDataObject = {};
	for (const p of ((extra.params as IDataObject)?.param as IDataObject[]) ?? []) {
		if (p.name) params[String(p.name)] = String(p.value ?? '');
	}

	const path = String(artifact.path ?? '');
	const body: IDataObject = {
		repo_full_name: repository,
		git_ref: String(scan.reference),
		image: imageName(repository, artifact),
		commit_sha: commitSha,
		artifact_path: path,
	};
	// Only a pipeline other than its directory's `.w8s/pipeline/` is named,
	// as the web app and wctl do.
	if (wanted !== shorthandId(path)) body.pipeline = wanted;
	if (Object.keys(params).length) body.params = params;
	if (environment) body.environment_id = environment;

	return (await w8sApiRequest.call(
		this,
		'POST',
		`/clusters/${seg(cluster)}/ci/runs`,
		body,
	)) as IDataObject;
}

/** With Wait for Completion, polls the run until it has finished. */
async function maybeWait(this: IExecuteFunctions, i: number, run: IDataObject): Promise<IDataObject> {
	if (!(this.getNodeParameter('wait', i, false) as boolean)) return run;
	const timeoutMs = (this.getNodeParameter('timeoutMinutes', i, 60) as number) * 60_000;
	const failOnFailure = this.getNodeParameter('failOnFailure', i, true) as boolean;
	const deadline = Date.now() + timeoutMs;
	let current = run;
	while (!isTerminal(current)) {
		if (Date.now() > deadline) {
			throw new NodeOperationError(
				this.getNode(),
				`Run ${String(run.id)} still ${String(current.status)} after the timeout; it was not stopped`,
				{ itemIndex: i },
			);
		}
		await sleep(10_000);
		current = await getRun.call(this, String(run.id));
	}
	if (failOnFailure && current.status !== 'Succeeded') {
		const stage = current.failed_stage ? ` (in ${String(current.failed_stage)})` : '';
		const message = current.status_message ? `: ${String(current.status_message)}` : '';
		throw new NodeOperationError(
			this.getNode(),
			`Run ${String(current.id)} ${String(current.status)}${stage}${message}`,
			{ itemIndex: i, description: await runUrl.call(this, String(current.id)) },
		);
	}
	return current;
}
