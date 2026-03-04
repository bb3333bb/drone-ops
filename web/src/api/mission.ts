
import { apiGet, apiPost } from "./http";
import type { Mission, MissionMedia } from "./types";

export const getMission = (id: string) => apiGet<Mission>(`/missions/${id}`);

export const listMissions = (params?: { site_id?: string; status?: string; from?: string; to?: string }) =>
    apiGet<{ items: Mission[] }>(`/missions${params ? '?' + new URLSearchParams(params as any) : ''}`).then(r => r.items);

export const getMissionMedia = (id: string) =>
    apiGet<{ items: MissionMedia[] }>(`/missions/${id}/media`).then(r => r.items);

export const addMissionMedia = (id: string, data: Partial<MissionMedia>) =>
    apiPost(`/missions/${id}/media`, data);
