import axios from "axios";
import { getSecureData } from "../../store";
import getConversationMessages from "../getConversationMessages";

jest.mock("axios");
jest.mock("../../store", () => ({ getSecureData: jest.fn() }));
jest.mock("../apiConfig", () => ({ API_BASE_URL: "https://example.test" }));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getSecureData).mockResolvedValue("session");
});

it("loads history from the configured backend with the signed-in session and a timeout", async () => {
  const data = { messages: [{ _id: "message" }], readOnly: true };
  jest.mocked(axios).mockResolvedValue({ data });
  await expect(getConversationMessages("chat", "user", true)).resolves.toEqual(data);
  expect(axios).toHaveBeenCalledWith({
    headers: { Authorization: "Bearer session" },
    method: "GET",
    url: "https://example.test/chat/messages/chat",
    params: { userId: "user" },
    timeout: 12000,
  });
});

it("preserves history returned as an array by an older server", async () => {
  const messages = [{ _id: "message" }];
  jest.mocked(axios).mockResolvedValue({ data: messages });
  await expect(getConversationMessages("chat", "user", true)).resolves.toEqual({ messages });
});

it("reports malformed history as a load error instead of an empty conversation", async () => {
  jest.mocked(axios).mockResolvedValue({ data: {} });
  await expect(getConversationMessages("chat", "user", true)).rejects.toThrow("Invalid chat history response.");
});
