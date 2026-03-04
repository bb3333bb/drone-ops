export type MonitorSchedule = {
  frequency: string;       // "once_daily" | "twice_daily"
  times_of_day: string[];  // e.g. ["08:00", "14:00"]
};

export type Zone = {
  id: string;
  site_id: string;
  name: string;
  kind: string;
  geometry: any;
  priority: number;
  tags?: string[];
  schedule?: MonitorSchedule;
  created_at?: string;
  updated_at?: string;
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
  zone_id?: string;
  hub_id?: string;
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
    distance_meters?: number;
  };
  planned_route?: GeoJSONLineString;
  waypoints?: Waypoint[];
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

export type Hub = {
  id: string;
  site_id: string;
  type: string;
  name: string;
  serial: string;
  status: string;
  last_seen_at?: string;
  online: boolean;
  last_seen_ago_seconds: number;
  location?: any; // GeoJSON Point or [lng, lat]
  stream_url?: string;
};

/** @deprecated Use Hub instead */
export type Asset = Hub;

export interface GeoJSONPoint {
  type: "Point";
  coordinates: number[];
}

export interface GeoJSONPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface GeoJSONLineString {
  type: "LineString";
  coordinates: number[][]; // [[lng, lat]]
}

export interface Waypoint {
  lat: number;
  lng: number;
  alt_m: number;
  action?: string;
}

export interface MissionMedia {
  id?: string;
  mission_id: string;
  flight_id?: string;
  type: "video" | "photo";
  url: string;
  captured_at_start: string;
  captured_at_end?: string;
  location?: GeoJSONPoint;
  footprint?: GeoJSONPolygon;
  heading?: number;
  fov_deg?: number;
  alt_m?: number;
}

export interface MissionReport {
  id: string;
  mission_id: string;
  start_time: string;
  end_time: string;
  execution_time_sec: number;
  distance_meters: number;
  images: ReportImage[];
  events: ReportEvent[];
  status: string;
  created_at: string;
}

export interface ReportImage {
  url: string;
  label: string;
  location: number[];
  timestamp: string;
}

export interface ReportEvent {
  type: string;
  message: string;
  timestamp: string;
  location?: number[];
}
