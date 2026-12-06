import type { ReactNode } from "react";
import { type RouteId, routeFor } from "@/lib/routes/map";
import { GeneratingPlaceScreen } from "@/components/consumer/GeneratingPlace";
import { HomeLoadingFrame } from "@/components/consumer/home/HomeLoadingFrame";
import { PlacePageSkeleton } from "@/components/consumer/overlay/DetailSkeletons";
import SearchLoading from "./(discovery)/search/loading";
import MeLoading from "./me/(hub)/loading";
import InstagramLoading from "./me/instagram/loading";
import PhoneLoading from "./me/phone/loading";
import WelcomeLoading from "./me/welcome/loading";
import PartnersLoading from "./me/partners/loading";
import PlanLoading from "./me/plan/loading";
import ProfileLoading from "./me/profile/loading";
import SettingsLoading from "./me/settings/(page)/loading";
import ContactLoading from "./me/settings/contact/loading";
import RefundsLoading from "./me/settings/refunds/loading";
import PayLoading from "./wallet/(pay)/loading";
import GiftLoading from "./me/gift/loading";
import SavedLoading from "./me/saved/loading";
import FeedbackLoading from "./me/settings/feedback/loading";
import ReservationPageLoading from "./reservation/[id]/loading";
import WalletPlaceLoading from "./wallet/place/[placeId]/loading";
import WalletGiftLoading from "./wallet/gift/[token]/loading";
import WalletAddCardLoading from "./me/methods/new/loading";
import WalletMethodsLoading from "./me/methods/loading";
import WalletSendLoading from "./wallet/send/loading";
import WalletPlaceSendLoading from "./wallet/place/[placeId]/send/loading";
import PlaceReserveLoading from "./place/[id]/reserve/loading";
import PlaceOffersLoading from "./place/[id]/offers/loading";
import PlaceContactLoading from "./place/[id]/contact/loading";
import PlaceReportLoading from "./place/[id]/report/loading";
import PlaceUpgradeLoading from "./place/[id]/upgrade/loading";
import PlaceMenuLoading from "./place/[id]/menu/[menuId]/loading";
import PayCodeLoading from "./wallet/pay/loading";
import PayTabLoading from "./wallet/bill/[billId]/loading";
import PayReceiptLoading from "./wallet/receipt/[paymentId]/loading";
import VisitLoading from "./me/tickets/visits/[visitId]/loading";
import CreditLoading from "./me/tickets/credits/[placeId]/[entry]/loading";
import GiftTicketLoading from "./me/tickets/gifts/[giftId]/loading";
import NotificationsLoading from "./me/notifications/loading";
import ReservationsLoading from "./reservations/upcoming/loading";
import TicketsLoading from "./me/tickets/loading";
import IntegrationsLoading from "./me/settings/integrations/loading";
import SignLoading from "./sign/loading";
import CardMethodLoading from "./me/methods/[cardId]/loading";
import RescheduleLoading from "./reservation/[id]/reschedule/loading";
import SocialPersonLoading from "./home/social/person/loading";

// One frame per screen in the route map (MESITA-3646): a screen without one
// is a type error, never a blank card.
const FRAMES: Record<RouteId, () => ReactNode> = {
  home: () => <HomeLoadingFrame />,
  homePopular: () => <HomeLoadingFrame />,
  homeSocial: () => <HomeLoadingFrame />,
  homeSocialPerson: () => <SocialPersonLoading />,
  search: () => <SearchLoading />,
  searchAdd: () => <SearchLoading />,
  searchGenerate: () => <SearchLoading />,
  searchAddDone: () => <SearchLoading />,
  place: () => <PlacePageSkeleton />,
  placeGoogle: () => (
    <div className="flex h-full min-h-0 flex-col">
      <GeneratingPlaceScreen variant="page" />
    </div>
  ),
  placeReserve: () => <PlaceReserveLoading />,
  placeOffers: () => <PlaceOffersLoading />,
  placeContact: () => <PlaceContactLoading />,
  placeReport: () => <PlaceReportLoading />,
  placeUpgrade: () => <PlaceUpgradeLoading />,
  placeMenu: () => <PlaceMenuLoading />,
  reservation: () => <ReservationPageLoading />,
  reservationReschedule: () => <RescheduleLoading />,
  pay: () => <PayLoading />,
  payCode: () => <PayCodeLoading />,
  payBill: () => <PayTabLoading />,
  payReceipt: () => <PayReceiptLoading />,
  walletPlace: () => <WalletPlaceLoading />,
  walletGift: () => <WalletGiftLoading />,
  meMethodsNew: () => <WalletAddCardLoading />,
  meMethod: () => <CardMethodLoading />,
  meMethods: () => <WalletMethodsLoading />,
  walletSend: () => <WalletSendLoading />,
  walletPlaceSend: () => <WalletPlaceSendLoading />,
  visit: () => <VisitLoading />,
  credit: () => <CreditLoading />,
  gift: () => <GiftTicketLoading />,
  me: () => <MeLoading />,
  sign: () => <SignLoading />,
  meProfile: () => <ProfileLoading />,
  meInstagram: () => <InstagramLoading />,
  mePhone: () => <PhoneLoading />,
  meWelcome: () => <WelcomeLoading />,
  mePartners: () => <PartnersLoading />,
  mePlan: () => <PlanLoading />,
  meGift: () => <GiftLoading />,
  meSaved: () => <SavedLoading />,
  meNotifications: () => <NotificationsLoading />,
  reservationsUpcoming: () => <ReservationsLoading />,
  reservationsPast: () => <ReservationsLoading />,
  reservationsCalendar: () => <ReservationsLoading />,
  meTicketsVisits: () => <TicketsLoading />,
  meTicketsKind: () => <TicketsLoading />,
  meSettings: () => <SettingsLoading />,
  meSettingsContact: () => <ContactLoading />,
  meSettingsRefunds: () => <RefundsLoading />,
  meSettingsFeedback: () => <FeedbackLoading />,
  meIntegrations: () => <IntegrationsLoading />,
};

// THE PLACEHOLDER IS THE LOADING SCREEN, NEVER A SPINNER (Pato, MESITA-2840:
// "why spinning and then placeholder, don't do that. just use the
// placeholder directly"). A tap on the bar lands on
// the (shell) boundary, and a full page load on the root one, before the
// target's own loading.tsx can mount; both drew a centred spinner, so Home
// came in as spinner → tiles. Both now draw the target's own frame, picked
// by the bare path (the proxy's x-pathname, which names the target on
// a navigation's request too). A place open that fell back to a full load
// (lib/navigate.ts) lands here too, so it draws the profile's silhouette,
// never a blank card with Home lit (Pato, MESITA-2973). Each Me box draws its
// own frame too (MESITA-3013): a hard load of /me/profile used to land on an
// empty card. The frame is the route map's (FRAMES above); an address with
// no row (a redirect on its way) gets the plain background.
export function ShellLoadingFor({ bare }: { bare: string }) {
  const id = routeFor(bare);
  if (id) return FRAMES[id]();
  return <div className="bg-background min-h-0 flex-1" aria-busy />;
}
