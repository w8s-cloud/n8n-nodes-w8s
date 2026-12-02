import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IPollFunctions,
} from 'n8n-workflow';

type Ctx = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

export const CREDENTIAL = 'w8sOAuth2Api';

/** The hub's origin from the credential, without a trailing slash. */
export async function hubUrl(this: Ctx): Promise<string> {
	const credentials = await this.getCredentials(CREDENTIAL);
	return String(credentials.hubUrl ?? 'https://www.w8s.cloud').replace(/\/+$/, '');
}

/**
 * One call to the hub's API (`<hub>/api<path>`) as the person the
 * credential signed in. The same API wctl and the web app use.
 */
export async function w8sApiRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs: IDataObject = {},
): Promise<any> {
	const options: IHttpRequestOptions = {
		method,
		url: `${await hubUrl.call(this)}/api${path}`,
		qs,
		body,
		json: true,
	};
	return this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, options);
}

/** Where a run can be watched in the web app. */
export async function runUrl(this: Ctx, id: string): Promise<string> {
	return `${await hubUrl.call(this)}/cicd/runs/${id}`;
}

/** Path segments are the caller's input: encode each one. */
export function seg(value: string): string {
	return encodeURIComponent(value);
}

/** `owner/repo`, split and checked. */
export function splitRepo(fullName: string): [string, string] {
	const parts = fullName.trim().split('/');
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		throw new Error(`Repository must be "owner/repo", not "${fullName}"`);
	}
	return [parts[0], parts[1]];
}

/** Never moves again (the hub's `CiRunStatus::is_terminal`). */
export const TERMINAL = ['Succeeded', 'Failed', 'Cancelled'];

export function isTerminal(run: IDataObject): boolean {
	return TERMINAL.includes(String(run.status));
}
