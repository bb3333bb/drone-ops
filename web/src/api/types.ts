export type Zone = {
  id: string;
  site_id: string;
  name: string;
  kind: string;
  geometry: any;
  priority: number;
  tags?: string[];
};

export type Task = {
  id: string;
  site_id: string;
  zone_id: string;
  rule_id: string;
  due_at: string;
  window: string;
  status: string;
  mission_id?: string;
  created_at: string;
};

export type Mission = {
  id: string;
  site_id: string;
  task_ids: string[];
  asset_id?: string;
  status: string;
  scheduled_at: string;
  created_at: string;
  updated_at: string;
  flight_id?: string;
  actual_started_at?: string;
  actual_ended_at?: string;
  execution_summary?: {
    duration_seconds: number;
    points_count: number;
  };
};

export type Alert = {
  id: string;
  site_id: string;
  type: string;
  severity: string;
  status: string;
  entity_type?: string;
  entity_id?: string;
  message: string;
  created_at: string;
  ack_by?: string;
  ack_at?: string;
};

export type Rule = {
  id: string;
  site_id: string;
  zone_id: string;
  frequency: string;
  windows: string[];
  tolerance_hr: number;
  enabled: boolean;
  anchor_at: string;
  created_at: string;
  updated_at: string;
};

export type ListResp<T> = { items: T[] };

export type FlightTrack = {
  type: string;
  coordinates: number[][];
};

export type Flight = {
  id: string;
  site_id: string;
  asset_id: string;
  mission_id?: string;
  started_at: string;
  ended_at?: string;
  last_seen_at: string;
  track: FlightTrack;
};

export type Asset = {
  id: string;
  site_id: string;
  type: string;
  name: string;
  serial: string;
  status: string;
  last_seen_at?: string;
  online: boolean;
  last_seen_ago_seconds: number;
};
