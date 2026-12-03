/** Why a list of placements cannot be hung in a room. */
export enum LayoutFault {
  UnknownSlot = "unknown-slot",
  SlotTaken = "slot-taken",
  ArtworkTwice = "artwork-twice",
  ImageSize = "image-size",
}
