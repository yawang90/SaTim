import { createClient } from '@supabase/supabase-js';
import prisma from "../config/prismaClient.js";
import * as XLSX from "xlsx";
import ExcelJS from 'exceljs';
import {runKoppenPythonScript} from "../../python/runPython.js";
import {runRScript} from "../../rCode/runR.js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseBucket = process.env.SUPABASE_BUCKET;
const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

export const storeSurveyExcel = async (filePath, fileBuffer, req) => {
    const { data, error } = await supabase.storage
        .from(process.env.SUPABASE_BUCKET)
        .upload(filePath, fileBuffer, {
            cacheControl: '3600',
            upsert: false,
            contentType: req.file.mimetype,
        });

    if (error) {
        console.error('Supabase upload error:', error);
        return null;
    }
    const project = Number(req.body.projectId);

    const survey = await prisma.survey.create({
        data: {
            title: req.body.title || 'Untitled Survey',
            description: req.body.description || '',
            excelFileUrl: filePath,
            projectId: project
        },
    });
    return survey;
};

export const findSurvey = async (surveyId) => {
    return prisma.survey.findFirst({
        where: {
            id: surveyId
        }
    });
}

export const findAllSurveys = async ({projectId}) => {
    const project = Number(projectId);

    return prisma.survey.findMany({
        where: {
            projectId: project
        }
    });
}

export const findOrCreateResponse = async({userId, surveyId}) => {
    const user = Number(userId);
    const existingResponse = await prisma.response.findFirst({
        where: {
            surveyId: surveyId,
            userId: user,
        },
        include: {
            questions: true,
        },
    });

    if (existingResponse) {
        return appendNewQuestionIfNeeded(existingResponse, surveyId);
    }

    const newResponse = await prisma.response.create({
        data: {
            survey: {
                connect: { id: surveyId },
            },
            user: { connect: { id: user } },
        },
        include: {
            questions: true,
        },
    });
    return appendNewQuestionIfNeeded(newResponse, surveyId);
}

export const getResponses = async({surveyId}) => {
    const existingResponses = await prisma.response.findMany({
        where: {
            surveyId: surveyId,
        },
        include: {
            questions: true,
        },
    });
    return existingResponses;
}

async function getResponse(responseId, surveyId) {
    const response = await prisma.response.findFirst({
        where: {
            id: responseId,
            surveyId: surveyId,
        },
        include: {
            questions: true,
        },
    });
    return response;
}

export const getEnrichedResponses = async ({surveyId, responseId}) => {
    const surveyRows = await getSurveyData(surveyId);
    const response = await getResponse(responseId, surveyId);
    const result = []
    response.questions.forEach((question) => {
        const resultQuestion = {};
        const competencesFromIndex = surveyRows[0].findIndex((cell) => {
            return String(cell).includes(question.competencesFrom);
        });
        const competencesToIndex = surveyRows[0].findIndex((cell) => {
            return String(cell).includes(question.competencesTo);
        });

        if (competencesFromIndex !== -1) {
            resultQuestion.competencesFromId = question.competencesFrom;
            resultQuestion.competencesFrom = surveyRows[2][competencesFromIndex];
        }
        if (competencesToIndex !== -1) {
            resultQuestion.competencesToId = question.competencesTo;
            resultQuestion.competencesTo = surveyRows[2][competencesToIndex];
        }
        resultQuestion.answer = question.answer;
        result.push(resultQuestion);
    });
    return result;
};

async function getSurveyData(surveyId) {
    const survey = await findSurvey(surveyId)
    if (!survey.excelFileUrl) {
        throw new Error('Failed to fetch Excel URL from Prisma');
    }
    const fileUrl = await getExcelURLFromSupabase(survey.excelFileUrl);
    const excelFile = await fetch(fileUrl);
    if (!excelFile.ok) {
        throw new Error('Failed to fetch Excel file from Supabase');
    }
    const buffer = await excelFile.arrayBuffer();
    const result = extractRows(buffer);
    const rows = Object.values(result);
    return rows;
}

export const findCompetences = async ({surveyId}) => {
    const rows = await getSurveyData(surveyId);
    const merged = rows[0].map((_, index) => {
        return rows.reduce((acc, row, colIndex) => {
            acc[`col${colIndex + 1}`] = row[index];
            return acc;
        }, {});
    });
    return merged;
}

export const saveAnswer = async ({answer, questionId}) => {
    const question = await prisma.question.update({
        where: { id: questionId },
        data: { answer },
    });
    return question;
}

export const createExcelFromResponse = async ({responseId}) => {
    const response = await prisma.response.findFirst({
        where: {
            id: responseId
        },
        include: {
            questions: true,
        },
    });
    const competencesRows = await getSurveyData(response.surveyId);
    const ids = competencesRows[0];
    const competencesIds = competencesRows[1];

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Matrix');
    sheet.addRow(['', ...competencesIds]);

    const result = await getQuestionKoppen(response.surveyId, response, true);
    ids.forEach((rowId) => {
        const index = ids.indexOf(rowId);
        const rowValues = [competencesIds[index]];
        ids.forEach((colId) => {
            const match = response.questions.find(
                (q) => q.competencesFrom.includes(rowId) && q.competencesTo.includes(colId)
            );
            if (match) {
                if (match.answer === 'Ja') {
                    rowValues.push('11');
                } else if (match.answer === 'Nein') {
                    rowValues.push('00');
                } else {
                    rowValues.push('999');
                }
            } else {
                rowValues.push('999');
            }
        });
        sheet.addRow(rowValues);
    });
    const indexMap = new Map();
    ids.forEach((id, index) => indexMap.set(id, index));
    result.p_yes.forEach(([a, b]) => {
        const row = indexMap.get(a) + 2;
        const col = indexMap.get(b) + 2;
        const cell = sheet.getCell(row, col);
        if (cell.value === '999') {
            cell.value = '1';
        }
    });

    result.p_no.forEach(([a, b]) => {
        const row = indexMap.get(a) + 2;
        const col = indexMap.get(b) + 2;
        const cell = sheet.getCell(row, col);
        if (cell.value === '999') {
            cell.value = '0';
        }
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return buffer;
}

function extractRows(buffer, numberRows) {
    const workbook = XLSX.read(buffer, {type: 'buffer'});
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet, {header: 1});

    const headers = rows[0].slice(0, numberRows);
    const result = {};

    headers.forEach((header, index) => {
        result[header] = rows.slice(1).map(row => row[index]);
    });
    return result;
}

async function getExcelURLFromSupabase(filePath) {
    const {data: signedUrlData, error: signedUrlError} = await supabase.storage
        .from(supabaseBucket)
        .createSignedUrl(filePath, 60 * 7 * 24);
    if (signedUrlError) {
        console.log(signedUrlError);
        throw new Error("Signed URL error");
    }
    const fileUrl = signedUrlData.signedUrl;
    return fileUrl;
}

async function appendNewQuestionIfNeeded(response, surveyId) {
    const questions = response.questions;
    const lastQuestion = questions.at(-1);

    if (questions.length === 0 || lastQuestion?.answer) {
        const newQuestion = await getQuestionKoppen(surveyId, response, false)
        if (newQuestion == null) {
            response.completed = true;
            return response;
        }
        questions.push(newQuestion);
    }

    return response;
}

async function getQuestionKoppen(surveyId, response, forExport) {
    const competences = await getSurveyData(surveyId);
    const yesAnswers = [];
    const noAnswers = [];
    response.questions.forEach((question) => {
        if (question.answer === 'Ja') {
            yesAnswers.push([question.competencesFrom[0], question.competencesTo[0]]);
        } else if (question.answer === 'Nein') {
            noAnswers.push([question.competencesFrom[0], question.competencesTo[0]]);
        }
    });
    const result = await runKoppenPythonScript(competences[0], yesAnswers, noAnswers, forExport);
    if (result === null) {
        return null;
    } else if (forExport) {
        const P_yes = result.P_yes;
        const P_no = result.P_no;
        return {p_yes: P_yes, p_no: P_no}
    } else {
        const competencesFrom = result[0];
            const competencesTo = result[1];
            const question = await prisma.question.create({
                data: {
                    response: {connect: {id: response.id}},
                    answer: null,
                    competencesFrom: Array.isArray(competencesFrom) ? competencesFrom : [competencesFrom],
                    competencesTo: Array.isArray(competencesTo) ? competencesTo : [competencesTo]
                },
            });
            return question;
        }
}

export const getExcelCompetencesFromSurvey = async (surveyId) => {
    const survey = await findSurvey(surveyId);
    if (!survey || !survey.excelFileUrl) {
        throw new Error("Survey Excel not found");
    }
    const fileUrl = await getExcelURLFromSupabase(survey.excelFileUrl);
    const excelFile = await fetch(fileUrl);
    if (!excelFile.ok) {
        throw new Error('Failed to fetch Excel file from Supabase');
    }
    const buffer = await excelFile.arrayBuffer();
    return { buffer: Buffer.from(buffer), fileName: `${survey.title || "survey"}.xlsx` };
};

export const getRPlot = async ({ surveyId, responseId }) => {
    const competences = await getSurveyData(surveyId);
    const response = await getResponse(responseId, surveyId);
    const dataset = [];

    response.questions.forEach((question) => {
        const row = {};
        if (question.answer === 'Ja') {
            row[question.competencesFrom[0]] = 1;
            row[question.competencesTo[0]] = 1;
        } else if (question.answer === 'Nein') {
            row[question.competencesFrom[0]] = 0;
            row[question.competencesTo[0]] = 0;
        }
        dataset.push(row);
    });
    const result = await runRScript({
        data: dataset,
        cluster: "A"
    });

    return result;
};