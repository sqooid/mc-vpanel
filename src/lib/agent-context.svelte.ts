import type { AgentContextItem } from './types.js';

export interface AgentContextProvider {
	id: string;
	label: string;
	get: () => AgentContextItem | null;
}

let providers = $state<Record<string, AgentContextProvider>>({});

/** Register a page/component context provider for the server agent. Returns an unregister function. */
export function registerAgentContext(provider: AgentContextProvider): () => void {
	providers = { ...providers, [provider.id]: provider };
	return () => {
		if (providers[provider.id]?.get !== provider.get) return;
		const next = { ...providers };
		delete next[provider.id];
		providers = next;
	};
}

export function agentContextProviders(): AgentContextProvider[] {
	return Object.values(providers);
}
