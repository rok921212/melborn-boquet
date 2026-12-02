-- AlterTable
ALTER TABLE "Address" ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "placeId" TEXT;

-- AlterTable
ALTER TABLE "DeliveryZone" ADD COLUMN     "colourHex" TEXT NOT NULL DEFAULT '#E8A0B4',
ADD COLUMN     "polygon" JSONB;

-- AlterTable
ALTER TABLE "FlowerType" ADD COLUMN     "aoMapUrl" TEXT,
ADD COLUMN     "lod0Url" TEXT,
ADD COLUMN     "lod1Url" TEXT,
ADD COLUMN     "lod2Url" TEXT,
ADD COLUMN     "maskMapUrl" TEXT,
ADD COLUMN     "normalMapUrl" TEXT,
ADD COLUMN     "roughnessMapUrl" TEXT,
ADD COLUMN     "thicknessMapUrl" TEXT;

-- AlterTable
ALTER TABLE "FlowerVariant" ADD COLUMN     "albedoUrl" TEXT,
ADD COLUMN     "hueShiftDeg" INTEGER;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "deliveryLat" DOUBLE PRECISION,
ADD COLUMN     "deliveryLng" DOUBLE PRECISION,
ADD COLUMN     "geocodePlaceId" TEXT,
ADD COLUMN     "pinAdjusted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pinDriftMetres" INTEGER,
ADD COLUMN     "zoneId" TEXT;

-- CreateTable
CREATE TABLE "GeocodeCache" (
    "placeId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GeocodeCache_pkey" PRIMARY KEY ("placeId")
);
