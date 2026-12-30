import { json } from '@sveltejs/kit';
import { FileError } from './files.js';
import { InstanceError } from './instances.js';

export function errorResponse(err: unknown) {
	if (err instanceof InstanceError || err instanceof FileError) {
		return json({ error: err.message }, { status: err.status });
	}
	return json(
		{ error: err instanceof Error ? err.message : 'Unexpected error' },
		{ status: 500 }
	);
}
