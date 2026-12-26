/** Only catalog metadata crosses the picker bridge. Images are packaged app assets. */
export interface GalleryEntry {
  id: string;
  title: string;
  family: string;
  bytes: number;
  tags: string[];
}

export interface TutorialGallery {
  kind: "gallery";
  title: string;
  items: GalleryEntry[];
}
