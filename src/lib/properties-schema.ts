export type PropertyType = 'string' | 'number' | 'boolean' | 'select';

export interface PropertyOption {
	value: string;
	label: string;
}

export interface PropertyDef {
	key: string;
	label: string;
	description: string;
	type: PropertyType;
	default: string;
	options?: PropertyOption[];
	min?: number;
	max?: number;
}

export interface PropertyGroup {
	id: string;
	title: string;
	description: string;
	fields: PropertyDef[];
}

export const PROPERTY_GROUPS: PropertyGroup[] = [
	{
		id: 'general',
		title: 'General',
		description: 'Basic server identity shown to players.',
		fields: [
			{
				key: 'motd',
				label: 'MOTD',
				description: 'Message shown in the multiplayer server list.',
				type: 'string',
				default: 'A Minecraft Server'
			},
			{
				key: 'enable-status',
				label: 'Enable status',
				description: 'Show the server in the multiplayer server list.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'white-list',
				label: 'Whitelist',
				description: 'Only allow whitelisted players to join.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'enforce-whitelist',
				label: 'Enforce whitelist',
				description: 'Kick players who are not on the whitelist.',
				type: 'boolean',
				default: 'false'
			}
		]
	},
	{
		id: 'gameplay',
		title: 'Gameplay',
		description: 'Rules that affect how the game is played.',
		fields: [
			{
				key: 'gamemode',
				label: 'Default gamemode',
				description: 'Gamemode for new players.',
				type: 'select',
				default: 'survival',
				options: [
					{ value: 'survival', label: 'Survival' },
					{ value: 'creative', label: 'Creative' },
					{ value: 'adventure', label: 'Adventure' },
					{ value: 'spectator', label: 'Spectator' }
				]
			},
			{
				key: 'difficulty',
				label: 'Difficulty',
				description: 'World difficulty level.',
				type: 'select',
				default: 'easy',
				options: [
					{ value: 'peaceful', label: 'Peaceful' },
					{ value: 'easy', label: 'Easy' },
					{ value: 'normal', label: 'Normal' },
					{ value: 'hard', label: 'Hard' }
				]
			},
			{
				key: 'hardcore',
				label: 'Hardcore',
				description: 'Players are permanently banned on death.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'pvp',
				label: 'PVP',
				description: 'Allow players to damage each other.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'force-gamemode',
				label: 'Force gamemode',
				description: 'Force players into the default gamemode on join.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'allow-flight',
				label: 'Allow flight',
				description: 'Prevent players from being kicked for flying.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'enable-command-block',
				label: 'Enable command blocks',
				description: 'Allow command blocks to run.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'op-permission-level',
				label: 'OP permission level',
				description: 'Default permission level for operators.',
				type: 'select',
				default: '4',
				options: [
					{ value: '1', label: '1 - Bypass spawn protection' },
					{ value: '2', label: '2 - Use /clear, /gamemode, ...' },
					{ value: '3', label: '3 - Use /ban, /kick, ...' },
					{ value: '4', label: '4 - Full operator access' }
				]
			},
			{
				key: 'player-idle-timeout',
				label: 'Idle timeout (minutes)',
				description: 'Kick idle players after this many minutes (0 = never).',
				type: 'number',
				default: '0',
				min: 0
			}
		]
	},
	{
		id: 'world',
		title: 'World',
		description: 'World generation and simulation settings.',
		fields: [
			{
				key: 'level-name',
				label: 'Level name',
				description: 'Directory name of the world save.',
				type: 'string',
				default: 'world'
			},
			{
				key: 'level-seed',
				label: 'Level seed',
				description: 'Seed for world generation (blank = random).',
				type: 'string',
				default: ''
			},
			{
				key: 'level-type',
				label: 'Level type',
				description: 'World generator preset.',
				type: 'string',
				default: 'minecraft:normal'
			},
			{
				key: 'generate-structures',
				label: 'Generate structures',
				description: 'Generate villages, temples, etc.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'spawn-monsters',
				label: 'Spawn monsters',
				description: 'Allow hostile mobs to spawn.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'spawn-animals',
				label: 'Spawn animals',
				description: 'Allow passive animals to spawn.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'spawn-npcs',
				label: 'Spawn NPCs',
				description: 'Allow villagers to spawn.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'view-distance',
				label: 'View distance (chunks)',
				description: 'Server view distance per player.',
				type: 'number',
				default: '10',
				min: 3,
				max: 32
			},
			{
				key: 'simulation-distance',
				label: 'Simulation distance (chunks)',
				description: 'Distance in chunks that entities tick.',
				type: 'number',
				default: '10',
				min: 3,
				max: 32
			},
			{
				key: 'max-tick-time',
				label: 'Max tick time (ms)',
				description: 'Warn/kill the server when a tick takes longer (-1 disables).',
				type: 'number',
				default: '60000',
				min: -1
			}
		]
	},
	{
		id: 'network',
		title: 'Network & access',
		description: 'Connection, authentication and remote access settings.',
		fields: [
			{
				key: 'online-mode',
				label: 'Online mode',
				description: 'Verify players against Mojang/Microsoft accounts.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'max-players',
				label: 'Max players',
				description: 'Maximum number of concurrent players.',
				type: 'number',
				default: '20',
				min: 1
			},
			{
				key: 'enforce-secure-profile',
				label: 'Enforce secure profile',
				description: 'Require players to have a signed chat profile.',
				type: 'boolean',
				default: 'true'
			},
			{
				key: 'prevent-proxy-connections',
				label: 'Prevent proxy connections',
				description: 'Reject connections from known proxy/VPN IPs.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'network-compression-threshold',
				label: 'Compression threshold',
				description: 'Packet size threshold for compression (-1 disables).',
				type: 'number',
				default: '256',
				min: -1
			},
			{
				key: 'enable-rcon',
				label: 'Enable RCON',
				description: 'Allow remote console connections.',
				type: 'boolean',
				default: 'false'
			},
			{
				key: 'rcon.port',
				label: 'RCON port',
				description: 'Port for the RCON remote console.',
				type: 'number',
				default: '25575',
				min: 1,
				max: 65535
			},
			{
				key: 'rcon.password',
				label: 'RCON password',
				description: 'Password for RCON connections.',
				type: 'string',
				default: ''
			}
		]
	}
];

export const SCHEMA_KEYS = new Set(
	PROPERTY_GROUPS.flatMap((group) => group.fields.map((field) => field.key))
);
