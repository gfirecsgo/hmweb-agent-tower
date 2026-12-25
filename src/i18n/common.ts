import type { Messages } from './index.ts';

/** Shared keys: agent states (used by the 3D scene, sidebar and panels). */
export const commonMessages: Messages = {
  en: {
    'state.available': 'Available',
    'state.working': 'Working',
    'state.waiting': 'Waiting for approval',
    'state.blocked': 'Blocked',
    'state.delivered': 'Delivered',
    'state.inactive': 'Not hired yet',
    'state.stopped': 'Stopped',
    'state.done': 'Done',
    'state.error': 'Error',
    'state.disconnected': 'Disconnected',
    'state.unknown': 'Unknown',
    'demo.badge': 'DEMO MODE — SIMULATED DATA',
    'brand.name': 'HMWEB Agent Tower',
    'brand.slogan': 'Your AI agents. Your virtual office.',
  },
  'pt-BR': {
    'state.available': 'Disponível',
    'state.working': 'Trabalhando',
    'state.waiting': 'Aguardando aprovação',
    'state.blocked': 'Bloqueado',
    'state.delivered': 'Entregue',
    'state.inactive': 'Ainda não contratado',
    'state.stopped': 'Parado',
    'state.done': 'Finalizado',
    'state.error': 'Erro',
    'state.disconnected': 'Desconectado',
    'state.unknown': 'Desconhecido',
    'demo.badge': 'MODO DEMONSTRAÇÃO — DADOS SIMULADOS',
    'brand.name': 'HMWEB Agent Tower',
    'brand.slogan': 'Your AI agents. Your virtual office.',
  },
};
