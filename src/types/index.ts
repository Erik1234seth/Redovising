export type Package = 'komplett';

export interface PackageInfo {
  id: Package;
  name: string;
  price: number;
  yearlyPrice: number;
  period: string;
  description: string;
  features: string[];
}
