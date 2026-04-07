import {
    createExcelFromResponse,
    findAllSurveys,
    findCompetences,
    findOrCreateResponse,
    findSurvey,
    getEnrichedResponses,
    getExcelCompetencesFromSurvey,
    getResponses, getRPlot,
    saveAnswer,
    storeSurveyExcel
} from "../services/surveyService.js";
import {nanoid} from 'nanoid';
import * as XLSX from 'xlsx';

export async function uploadSurveyExcel(req, res) {
    try {
        if (!req.file) {
            return res.status(400).json({error: 'No file uploaded'});
        }

        const {originalname, buffer} = req.file;
        const modifiedBuffer = addUniqueTechnicalId(buffer);
        const filePath = `${nanoid()}-${originalname}`;
        const survey = await storeSurveyExcel(filePath, modifiedBuffer, req);

        if (!survey) {
            return res.status(500).json({error: 'File upload failed'});
        }

        res.json(survey);
    } catch (err) {
        console.error('Upload survey error:', err);
        return res.status(500).json({error: 'Internal server error'});
    }
}

export async function getSurvey(req, res) {
    const {surveyId} = req.query;
    if (!surveyId) {
        return res.status(400).json({message: 'Missing surveyId'});
    }
    const survey = await findSurvey(surveyId);
    res.json(survey)
}

export const getAllSurveys = async (req, res) => {
    const {projectId} = req.query;
    if (!projectId) {
        return res.status(400).json({message: 'Missing projectId'});
    }
    const surveys = await findAllSurveys({projectId});
    res.json(surveys)
}

export const getOrCreateResponse = async (req, res) => {
    const {userId, surveyId} = req.query;
    if (!userId) {
        return res.status(400).json({message: 'Missing userId'});
    }
    if (!surveyId) {
        return res.status(400).json({message: 'Missing surveyId'});
    }
    const response = await findOrCreateResponse({userId, surveyId});
    res.json(response)
}

export const getResponsesBySurvey = async (req, res) => {
    const {surveyId} = req.query;
    if (!surveyId) {
        return res.status(400).json({message: 'Missing surveyId'});
    }
    const response = await getResponses({surveyId});
    res.json(response)
}

export const getEnrichedResponsesBySurvey = async (req, res) => {
    const surveyId = req.query;
    const responseId = req.query;
    if (!surveyId || !responseId) {
        return res.status(400).json({message: 'Missing surveyId or responseId'});
    }
    const response = await getEnrichedResponses(surveyId, responseId);
    res.json(response)
}

export const addUniqueTechnicalId = (buffer) => {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: null });
    const headers = rows[0];
    const newHeaders = ['_tech_id', ...headers];
    const updatedRows = rows.slice(1).filter(row => row.some(cell => cell !== null && cell !== '')).map(row => [nanoid(), ...row]);
    const finalRows = [newHeaders, ...updatedRows];
    const newWorksheet = XLSX.utils.aoa_to_sheet(finalRows);
    const newWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(newWorkbook, newWorksheet, sheetName);
    return XLSX.write(newWorkbook, { type: 'buffer', bookType: 'xlsx' });
};

export const getCompetences = async (req, res) => {
    const {surveyId} = req.query;
    if (!surveyId) {
        return res.status(400).json({message: 'Missing surveyId'});
    }
    const competences = await findCompetences({surveyId});
    res.json(competences)
}

export const saveAnswerToResponse = async (req, res) => {
    try {
        const { answer, questionId } = req.body;
        if (!questionId || !answer) {
            return res.status(400).json({ message: 'Missing or invalid input data' });
        }
        const question = await saveAnswer({answer, questionId});
        return res.status(201).json(question);
    } catch (error) {
        console.error('Error creating question:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

export const getResponseExcel = async (req, res) => {
    const responseId = req.query;
    if (!responseId) {
        return res.status(400).json({message: 'Missing responseId'});
    }
    const response = await createExcelFromResponse(responseId);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="qmatrix.xlsx"');
    res.send(response);
}

export const getCompetenceExcel = async (req, res) => {
    try {
        const { surveyId } = req.query;
        if (!surveyId) {
            return res.status(400).json({ message: "Missing surveyId" });
        }

        const { buffer, fileName } = await getExcelCompetencesFromSurvey(surveyId);

        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.send(buffer);
    } catch (err) {
        console.error("Error fetching survey Excel:", err);
        res.status(500).json({ message: err.message || "Internal server error" });
    }
};


export const getKnowledgeSpacePlot = async (req, res) => {
    try {
        const { surveyId, responseId } = req.query;
        if (!surveyId || !responseId) {
            return res.status(400).json({ message: "Missing surveyId or responseId" });
        }
        const result = await getRPlot({ surveyId, responseId });
        res.json(result);

    } catch (err) {
        console.error("R plot error:", err);
        res.status(500).json({ message: err.message });
    }
};