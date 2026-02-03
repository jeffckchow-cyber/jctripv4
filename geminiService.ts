
import { GoogleGenAI, Type } from "@google/genai";

export const getCityWeather = async (city: string) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const prompt = `What is the current temperature in ${city}? Return only a JSON object with 'temp' (number in Celsius) and 'condition' (short string).`;
  
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            temp: { type: Type.NUMBER },
            condition: { type: Type.STRING }
          },
          required: ["temp"]
        }
      }
    });
    return JSON.parse(response.text || '{"temp": 20, "condition": "Sunny"}');
  } catch (e) {
    console.error("Weather Fetch Error:", e);
    return { temp: 22, condition: "Partly Cloudy" };
  }
};

export const analyzeTravelDocument = async (base64Data: string, mimeType: string) => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const data = base64Data.split(',')[1];
  
  const filePart = {
    inlineData: {
      mimeType: mimeType,
      data: data,
    },
  };
  
  const promptPart = {
    text: `You are a world-class travel logistics expert. Look at this travel document (can be a flight ticket, hotel confirmation, attraction ticket, or receipt).
    
    1. Determine the category: FLIGHT, STAY, ACTIVITY, or EXPENSE.
    2. Extract the following fields as accurately as possible:
       - title: Name of airline/hotel/merchant.
       - startTime: Departure or Check-in time (ISO format YYYY-MM-DDTHH:mm).
       - endTime: Arrival or Check-out time (ISO format YYYY-MM-DDTHH:mm).
       - location: City/address of departure or hotel.
       - locationEnd: City of arrival (flights only).
       - notes: Confirmation numbers, gate info, or room type.
       - amount: Total cost including currency symbol if it's an expense.
       - flightNo: e.g., AA123.
    
    Return the result as a JSON array of objects, even if there is only one.`
  };

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-pro-preview", 
      contents: { parts: [filePart, promptPart] },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              startTime: { type: Type.STRING },
              endTime: { type: Type.STRING },
              location: { type: Type.STRING },
              locationEnd: { type: Type.STRING },
              notes: { type: Type.STRING },
              category: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              flightNo: { type: Type.STRING },
              labels: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING }
                  }
                }
              }
            },
            required: ["title"]
          }
        }
      }
    });
    return JSON.parse(response.text || '[]');
  } catch (e) {
    console.error("Document Analysis Error:", e);
    throw new Error("Gemini failed to analyze the document.");
  }
};
