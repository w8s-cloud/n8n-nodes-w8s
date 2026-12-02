import type { Icon, ICredentialType, INodeProperties } from 'n8n-workflow';

/**
 * Signs a person in to w8s through its Keycloak and calls the hub's API as
 * them: every run a workflow starts is that person's, allowed by their own
 * role in the organisation. Public client `w8s-n8n`, code flow with PKCE;
 * `offline_access` so the workflow keeps working after the browser
 * session ends.
 */
export class W8sOAuth2Api implements ICredentialType {
	name = 'w8sOAuth2Api';

	extends = ['oAuth2Api'];

	displayName = 'w8s OAuth2 API';

	icon: Icon = 'file:../icons/w8s.svg';

	documentationUrl = 'https://github.com/w8s-cloud/n8n-nodes-w8s#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Hub URL',
			name: 'hubUrl',
			type: 'string',
			default: 'https://www.w8s.cloud',
			description: 'Where your w8s hub is. Leave as is for w8s.cloud.',
			required: true,
		},
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'pkce',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default:
				'={{$self["hubUrl"].replace(/\\/+$/, "")}}/auth/realms/w8s/protocol/openid-connect/auth',
			required: true,
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default:
				'={{$self["hubUrl"].replace(/\\/+$/, "")}}/auth/realms/w8s/protocol/openid-connect/token',
			required: true,
		},
		{
			displayName: 'Client ID',
			name: 'clientId',
			type: 'hidden',
			default: 'w8s-n8n',
		},
		{
			displayName: 'Client Secret',
			name: 'clientSecret',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default: 'openid offline_access',
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'body',
		},
	];
}
