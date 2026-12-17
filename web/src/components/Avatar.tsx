// Petite tête d'un agent : son personnage, endormi si ce n'est qu'un rôle proposé.
import { Character } from './Character';
import { exists, type Agent } from '@shared/types';

export function Avatar({ agent, size = 40, color }: { agent: Pick<Agent, 'id' | 'name' | 'color' | 'state' | 'look'>; size?: number; color?: string }) {
  return <Character id={agent.id} color={color ?? agent.color} name={agent.name} look={agent.look} size={size} mood={exists(agent.state) ? 'idle' : 'sleep'} />;
}
