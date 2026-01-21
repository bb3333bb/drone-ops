package asset

import (
	"context"
	"errors"
	"strings"
	"time"

	ad "drone-ops/internal/domain/asset"
	"drone-ops/internal/domain/zone"

	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type Service struct {
	zoneRepo  ZoneRepo
	assetRepo AssetRepo
}

func NewService(db *mongo.Database) *Service {
	return &Service{
		zoneRepo:  NewMongoZoneRepo(db),
		assetRepo: NewMongoAssetRepo(db),
	}
}

func (s *Service) Ensure(ctx context.Context) error {
	if err := s.zoneRepo.EnsureIndexes(ctx); err != nil {
		return err
	}
	return s.assetRepo.EnsureIndexes(ctx)
}

//
// -------------------- ZONES (FIX: restore these methods) --------------------
//

func (s *Service) CreateZone(ctx context.Context, z zone.Zone) (zone.Zone, error) {
	z.SiteID = strings.TrimSpace(z.SiteID)
	z.Name = strings.TrimSpace(z.Name)

	if z.SiteID == "" {
		return zone.Zone{}, errors.New("site_id is required")
	}
	if z.Name == "" {
		return zone.Zone{}, errors.New("name is required")
	}
	if z.Kind == "" {
		return zone.Zone{}, errors.New("kind is required")
	}
	if z.Geometry == nil {
		return zone.Zone{}, errors.New("geometry is required (GeoJSON)")
	}

	oid, err := s.zoneRepo.CreateZone(ctx, z)
	if err != nil {
		return zone.Zone{}, err
	}
	z.ID = oid
	return z, nil
}

func (s *Service) GetZone(ctx context.Context, id primitive.ObjectID) (*zone.Zone, error) {
	return s.zoneRepo.GetZone(ctx, id)
}

func (s *Service) ListZones(ctx context.Context, siteID, kind string, limit int) ([]zone.Zone, error) {
	return s.zoneRepo.ListZones(ctx, siteID, kind, limit)
}

func (s *Service) UpdateZone(ctx context.Context, id primitive.ObjectID, upd ZoneUpdate) (*zone.Zone, error) {
	return s.zoneRepo.UpdateZone(ctx, id, upd)
}

func (s *Service) DeleteZone(ctx context.Context, id primitive.ObjectID) error {
	return s.zoneRepo.DeleteZone(ctx, id)
}

//
// -------------------- ASSETS (Drone/Station) --------------------
//

func (s *Service) CreateAsset(ctx context.Context, a ad.Asset) (ad.Asset, error) {
	now := time.Now().UTC()
	a.SiteID = strings.TrimSpace(a.SiteID)
	a.Name = strings.TrimSpace(a.Name)
	a.Serial = strings.TrimSpace(a.Serial)

	if a.SiteID == "" {
		return ad.Asset{}, errors.New("site_id is required")
	}
	if a.Type == "" {
		return ad.Asset{}, errors.New("type is required (drone|station)")
	}
	if a.Name == "" {
		return ad.Asset{}, errors.New("name is required")
	}
	if a.Serial == "" {
		return ad.Asset{}, errors.New("serial is required")
	}
	if a.Status == "" {
		a.Status = ad.StatusActive
	}

	switch a.Type {
	case ad.TypeDrone:
		if a.Drone == nil {
			a.Drone = &ad.DroneCapabilities{}
		}
	case ad.TypeStation:
		if a.Location == nil {
			return ad.Asset{}, errors.New("location is required for station (GeoJSON Point)")
		}
		if a.Station == nil {
			a.Station = &ad.StationSpec{}
		}
	default:
		return ad.Asset{}, errors.New("invalid type")
	}

	a.CreatedAt = now
	a.UpdatedAt = now

	oid, err := s.assetRepo.Create(ctx, a)
	if err != nil {
		return ad.Asset{}, err
	}
	a.ID = oid
	return a, nil
}

func (s *Service) GetAsset(ctx context.Context, id primitive.ObjectID) (*ad.Asset, error) {
	return s.assetRepo.Get(ctx, id)
}

func (s *Service) ListAssets(ctx context.Context, siteID, typ, status string, limit int) ([]ad.Asset, error) {
	return s.assetRepo.List(ctx, siteID, typ, status, limit)
}

func (s *Service) UpdateAsset(ctx context.Context, id primitive.ObjectID, upd AssetUpdate) (*ad.Asset, error) {
	return s.assetRepo.Update(ctx, id, upd)
}

func (s *Service) DeleteAsset(ctx context.Context, id primitive.ObjectID) error {
	return s.assetRepo.Delete(ctx, id)
}
