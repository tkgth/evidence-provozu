export type DetailSectionKey = string;

export interface Provoz {
  firma: string;
  cisloProvozu: string;
  nazevKlientaProvozu: string;
  ulice: string;
  mesto: string;
  kraj: string;
  psc: string;
  manazerProvozu: string;
  email: string;
  mobil: string;
  oblastniManazer: string;
  financniUcetni: string;
  mzdovaUcetni: string;
  hygienik: string;
  icp: string;
  datumZahajeni: string | null;
  datumUkonceni: string | null;
}

export interface DetailSection {
  key: DetailSectionKey;
  title: string;
  description: string;
}
