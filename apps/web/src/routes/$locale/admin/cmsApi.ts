import { apiClient } from "../../../store/authStore";

export type { CMSQuestion as AdminCMSQuestion, EditorialReviewChecklistDTO } from "@planetlogi/api-client";

export const cmsApi = {
  getOverview: apiClient.getAdminCmsOverview,
  saveQuestion: apiClient.saveCmsQuestion,
  submitForReview: apiClient.submitCmsForReview,
  reviewQuestion: apiClient.reviewCmsQuestion,
  publishQuestion: apiClient.publishCmsQuestion,
  previewGenerator: apiClient.previewCmsGenerator,
  createFeedback: apiClient.createCmsFeedback,
  triageFeedback: apiClient.triageCmsFeedback,
  getSupportTickets: apiClient.getAdminSupportTickets,
  replySupportTicket: apiClient.replyAdminSupportTicket,
  getTtsMetrics: apiClient.getTtsMetrics,
  synthesizeTts: apiClient.synthesizeTts,
};
