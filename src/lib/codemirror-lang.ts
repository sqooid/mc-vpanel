import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/lang-xml';
import { StreamLanguage } from '@codemirror/language';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';
import type { Extension } from '@codemirror/state';

export function languageForPath(filePath: string): Extension {
	const lower = filePath.toLowerCase();
	const base = lower.split('/').pop() ?? '';
	const ext = base.includes('.') ? base.split('.').pop()! : '';
	if (ext === 'json' || base === 'modlist.html') return json();
	if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return javascript();
	if (ext === 'xml' || ext === 'html' || ext === 'htm' || ext === 'mcmeta') return xml();
	if (base === 'server.properties' || ext === 'properties' || ext === 'conf' || ext === 'cfg' || ext === 'ini') {
		return StreamLanguage.define(properties);
	}
	if (ext === 'toml') return StreamLanguage.define(toml);
	if (ext === 'yml' || ext === 'yaml') return StreamLanguage.define(yaml);
	if (ext === 'sh' || base.endsWith('.sh')) return StreamLanguage.define(shell);
	return [];
}
